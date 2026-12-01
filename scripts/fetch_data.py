#!/usr/bin/env python3
"""Fetch public Binance Copy Trading data for Eth孫滿倉 and write data.json / data.js.

Standard library only. Exits non-zero (without touching existing output) on any
API error or an empty closed-position list, so automated runs never clobber good data.
"""
import json
import os
import sys
import time
import urllib.request
import urllib.error
from datetime import datetime, timedelta, timezone

PUBLIC_ID = "5221328836951983617"
PRIVATE_ID = "5300659356434760449"
BASE = "https://www.binance.com/bapi/futures/v1"
TZ = timezone(timedelta(hours=8))  # Asia/Taipei
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Accept": "application/json",
    "Content-Type": "application/json",
    "clienttype": "web",
    "lang": "zh-TW",
}


class FetchError(Exception):
    pass


def request(url, body=None, retries=3):
    data = json.dumps(body).encode() if body is not None else None
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, data=data, headers=HEADERS, method="POST" if data else "GET")
            with urllib.request.urlopen(req, timeout=30) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            if payload.get("code") != "000000" or not payload.get("success", True):
                raise FetchError(f"Binance error {payload.get('code')}: {payload.get('message')} ({url})")
            return payload.get("data")
        except urllib.error.HTTPError as e:
            last = FetchError(f"HTTP {e.code} for {url}")
            if e.code in (403, 451):
                break  # geo-block / forbidden: retrying will not help
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, FetchError) as e:
            last = e if isinstance(e, FetchError) else FetchError(f"{type(e).__name__}: {e} ({url})")
        time.sleep(2 * (attempt + 1))
    raise last


def f(x, default=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return default


def detail(pid):
    d = request(f"{BASE}/friendly/future/copy-trade/lead-portfolio/detail?portfolioId={pid}")
    if not d:
        raise FetchError(f"empty detail for {pid}")
    keep = ["leadPortfolioId", "nickname", "avatarUrl", "status", "portfolioType", "favoriteCount",
            "currentCopyCount", "maxCopyCount", "totalCopyCount", "marginBalance", "aumAmount", "copyAum",
            "copierPnl", "profitSharingRate", "startTime", "sharpRatio", "lockPeriod", "badgeName",
            "lastTradeTime", "positionShow", "fixedRadioMinCopyUsd"]
    out = {k: d.get(k) for k in keep}
    out["tags"] = [t.get("tagLangKeyMessage") or t.get("tagName") for t in (d.get("tagItemVos") or [])]
    return out


def performance(pid):
    res = {}
    for tr in ("7D", "30D", "90D"):
        res[tr] = request(f"{BASE}/public/future/copy-trade/lead-portfolio/performance?portfolioId={pid}&timeRange={tr}") or {}
    return res


def charts(pid):
    res = {}
    for tr in ("30D", "90D"):
        for dt in ("ROI", "PNL"):
            pts = request(f"{BASE}/public/future/copy-trade/lead-portfolio/chart-data?dataType={dt}&portfolioId={pid}&timeRange={tr}") or []
            res[f"{dt}_{tr}"] = [[p["dateTime"], round(f(p["value"]), 4)] for p in pts]
    return res


def position_history(pid):
    seen, trades, page = set(), [], 1
    total = None
    while page <= 100:
        d = request(f"{BASE}/friendly/future/copy-trade/lead-portfolio/position-history",
                    {"pageNumber": page, "pageSize": 20, "portfolioId": pid}) or {}
        lst = d.get("list") or []
        total = d.get("total", total)
        for t in lst:
            key = (t.get("positionId"), t.get("opened"), t.get("closed"), t.get("symbol"), t.get("side"))
            if key in seen:
                continue
            seen.add(key)
            trades.append(t)
        if not lst or len(lst) < 20 or (total is not None and len(trades) >= total):
            break
        page += 1
        time.sleep(0.4)
    return trades, total


def open_positions(pid):
    d = request(f"{BASE}/friendly/future/copy-trade/lead-data/positions?portfolioId={pid}") or []
    out = []
    for p in d:
        if f(p.get("positionAmount")) != 0:
            out.append({k: p.get(k) for k in ("symbol", "positionSide", "positionAmount", "entryPrice",
                                                "markPrice", "unrealizedProfit", "leverage", "isolated", "notionalValue")})
    return out


def ts8(ms):
    return datetime.fromtimestamp(ms / 1000, TZ)


def bucket(trades):
    n = len(trades)
    wins = sum(1 for t in trades if t["pnl"] > 0)
    pnl = sum(t["pnl"] for t in trades)
    hold = [t["holdMin"] for t in trades]
    return {
        "count": n,
        "wins": wins,
        "losses": n - wins,
        "winRate": round(wins / n * 100, 2) if n else 0,
        "pnl": round(pnl, 4),
        "avgPnl": round(pnl / n, 4) if n else 0,
        "maxWin": round(max((t["pnl"] for t in trades), default=0), 4),
        "maxLoss": round(min((t["pnl"] for t in trades), default=0), 4),
        "avgHoldMin": round(sum(hold) / n, 1) if n else 0,
        "medianHoldMin": round(sorted(hold)[n // 2], 1) if n else 0,
    }


HOLD_BINS = [("<1h", 60), ("1-4h", 240), ("4-12h", 720), ("12-24h", 1440), ("1-3天", 4320), (">3天", float("inf"))]


def build(trades_raw):
    trades = []
    for t in trades_raw:
        o, c = int(t["opened"]), int(t["closed"])
        trades.append({
            "symbol": t["symbol"],
            "side": t.get("side"),
            "opened": o,
            "closed": c,
            "holdMin": round((c - o) / 60000, 1),
            "avgCost": f(t.get("avgCost")),
            "avgClose": f(t.get("avgClosePrice")),
            "maxQty": f(t.get("maxOpenInterest")),
            "pnl": round(f(t.get("closingPnl")), 4),
            "leverage": t.get("leverage"),
            "roi": round(f(t.get("roi")) * 100, 2),
            "month": ts8(c).strftime("%Y-%m"),
            "day": ts8(c).strftime("%Y-%m-%d"),
        })
    trades.sort(key=lambda x: x["closed"], reverse=True)

    months = {}
    for t in trades:
        months.setdefault(t["month"], []).append(t)
    monthly = []
    for m in sorted(months):
        ts = months[m]
        days, syms = {}, {}
        for t in ts:
            days[t["day"]] = round(days.get(t["day"], 0) + t["pnl"], 4)
            syms[t["symbol"]] = round(syms.get(t["symbol"], 0) + t["pnl"], 4)
        monthly.append({"month": m, **bucket(ts), "daily": sorted(days.items()), "symbols": sorted(syms.items(), key=lambda x: -x[1])})

    sym = {}
    for t in trades:
        sym.setdefault(t["symbol"], []).append(t)
    symbols = sorted(({"symbol": s, **bucket(v)} for s, v in sym.items()), key=lambda x: -x["pnl"])

    sides = {s: bucket([t for t in trades if t["side"] == s]) for s in ("Long", "Short")}

    hold_dist = []
    lo = 0
    for label, hi in HOLD_BINS:
        sel = [t for t in trades if lo <= t["holdMin"] < hi]
        hold_dist.append({"label": label, "count": len(sel), "pnl": round(sum(t["pnl"] for t in sel), 4)})
        lo = hi

    summary = bucket(trades)
    summary["firstOpen"] = min(t["opened"] for t in trades)
    summary["lastClose"] = max(t["closed"] for t in trades)
    return trades, monthly, symbols, sides, hold_dist, summary


def main():
    try:
        pub_detail = detail(PUBLIC_ID)
        pub_perf = performance(PUBLIC_ID)
        pub_chart = charts(PUBLIC_ID)
        raw, total = position_history(PUBLIC_ID)
        if not raw:
            raise FetchError("position-history returned no closed positions")
        opens = open_positions(PUBLIC_ID)
        priv_detail = detail(PRIVATE_ID)
        priv_perf = performance(PRIVATE_ID)
        priv_chart = charts(PRIVATE_ID)
    except FetchError as e:
        print(f"[fetch_data] ABORT: {e}", file=sys.stderr)
        sys.exit(1)

    trades, monthly, symbols, sides, hold_dist, summary = build(raw)
    summary["apiTotal"] = total
    now = datetime.now(TZ)
    data = {
        "generatedAt": int(now.timestamp() * 1000),
        "generatedAtText": now.strftime("%Y/%m/%d %H:%M"),
        "timezone": "UTC+8",
        "public": {"id": PUBLIC_ID, "detail": pub_detail, "performance": pub_perf, "charts": pub_chart},
        "private": {"id": PRIVATE_ID, "detail": priv_detail, "performance": priv_perf, "charts": priv_chart},
        "openPositions": opens,
        "summary": summary,
        "monthly": monthly,
        "symbols": symbols,
        "sides": sides,
        "holdDist": hold_dist,
        "trades": trades,
    }
    js = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    for name, content in (("data.json", js), ("data.js", f"window.ETH_SUN_DATA = {js};\n")):
        path = os.path.join(ROOT, name)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(content)
        os.replace(tmp, path)
    print(f"[fetch_data] OK trades={len(trades)} (api total={total}) open={len(opens)} "
          f"range={ts8(summary['firstOpen']):%Y-%m-%d}~{ts8(summary['lastClose']):%Y-%m-%d} pnl={summary['pnl']:.2f}")


if __name__ == "__main__":
    main()
