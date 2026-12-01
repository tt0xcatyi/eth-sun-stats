(function () {
  'use strict';
  const D = window.ETH_SUN_DATA;
  const main = document.getElementById('main');
  if (!D) { main.innerHTML = '<div class="card">資料載入失敗，請稍後再試。</div>'; return; }

  // ---------- helpers ----------
  const TZ_MS = 8 * 3600 * 1000;
  const pad = n => String(n).padStart(2, '0');
  const d8 = ms => { const d = new Date(ms + TZ_MS); return d; };
  const fmtDT = ms => { const d = d8(ms); return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const fmtD = ms => { const d = d8(ms); return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`; };
  const fmtMD = ms => { const d = d8(ms); return `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`; };
  const num = (v, dp = 2) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const money = (v, dp = 2) => (v < 0 ? '-$' : '$') + num(Math.abs(v), dp);
  const sMoney = (v, dp = 2) => (v > 0 ? '+' : '') + money(v, dp);
  const pct = (v, dp = 2) => (v > 0 ? '+' : '') + num(v, dp) + '%';
  const cls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const dur = m => { m = Math.round(m); if (m < 60) return m + ' 分'; const h = Math.floor(m / 60); if (h < 24) return `${h} 時 ${m % 60} 分`; return `${Math.floor(h / 24)} 天 ${h % 24} 時`; };
  const sym = s => s.replace(/USDT$/, '');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const kpi = (label, val, foot = '', c = '') => `<div class="card"><div class="kpi-label">${label}</div><div class="kpi-val ${c}">${val}</div>${foot ? `<div class="kpi-foot">${foot}</div>` : ''}</div>`;
  const GREEN = '#0e9f6e', RED = '#e02424', BLUE = '#1a56db';

  Chart.defaults.font.family = "-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang TC','Microsoft JhengHei',sans-serif";
  Chart.defaults.font.size = 11;
  Chart.defaults.color = '#6b7280';
  Chart.defaults.maintainAspectRatio = false;
  let charts = [];
  const mk = (id, cfg) => { const c = new Chart(document.getElementById(id), cfg); charts.push(c); return c; };
  const killCharts = () => { charts.forEach(c => c.destroy()); charts = []; };
  const barCfg = (labels, data, opts = {}) => ({
    type: 'bar',
    data: { labels, datasets: [{ data, backgroundColor: data.map(v => v >= 0 ? 'rgba(14,159,110,.8)' : 'rgba(224,36,36,.8)'), borderRadius: 4, maxBarThickness: 38 }] },
    options: Object.assign({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => sMoney(c.raw) } } }, scales: { x: { grid: { display: false } }, y: { grid: { color: '#f1f2f4' } } } }, opts)
  });

  // ---------- dataset (含歷史專案) ----------
  const DS_LABELS = { all: '全部（含主號＋小號歷史專案）', main: '僅主號（目前＋歷史專案）', current: '僅主號目前專案' };
  const SRC_TAG = { main_current: ['主號・目前', 'src-cur'], main_history: ['主號・歷史', 'src-mh'], alt_btc_history: ['小號・歷史', 'src-alt'] };
  let dsKey = D.defaultDataset || 'all', X, S;
  function setDataset(k) {
    dsKey = D.datasets[k] ? k : 'all';
    const ds = D.datasets[dsKey];
    X = Object.assign({}, ds, { trades: D.trades.filter(t => ds.sources.includes(t.src)) });
    S = X.summary;
    document.getElementById('rangeBadge').textContent = `${fmtD(S.firstOpen)} — ${fmtD(S.lastClose)}`;
    buildMonthNav();
  }
  const dsBar = () => `<div class="ds-bar"><span class="ds-label">統計範圍</span><span class="seg ds-seg" id="segDs">${Object.keys(DS_LABELS).map(k => `<button data-ds="${k}" class="${k === dsKey ? 'on' : ''}">${DS_LABELS[k]}</button>`).join('')}</span></div>`;
  const histNotice = () => { const A = D.accounts || {}, mh = A.main_history || {}, al = A.alt_btc_history || {}, ac = D.archiveCounts || {}; const n = (ac.main_history || 0) + (ac.alt_btc_history || 0);
    return `<div class="notice">ℹ️ <b>歷史專案透明揭露：</b>主號已關閉過 <b>${mh.closeLeadCount ?? '—'}</b> 個歷史帶單專案、小號「${esc(al.nickname || 'Btc止损迟到')}」已關閉過 <b>${al.closeLeadCount ?? '—'}</b> 個歷史專案（幣安 closeLeadCount）。幣安公開介面僅保留約 120 天內的舊單（2026/08 以前已被平台截斷），本站已永久歸檔 <b>${n}</b> 筆歷史專案紀錄（主號 ${ac.main_history || 0} 筆、小號 ${ac.alt_btc_history || 0} 筆），避免到期消失。</div>`; };
  const srcTag = src => { const t = SRC_TAG[src] || [src, '']; return `<span class="tag ${t[1]}">${t[0]}</span>`; };

  // ---------- header ----------
  document.getElementById('updatedPill').innerHTML = `<span class="dot"></span><span class="lbl">最後更新：</span>${esc(D.generatedAtText)} (UTC+8)`;

  // ---------- sidebar ----------
  // 月報酬率（保證金加權）= 該月 Σ已實現盈虧 ÷ 該月 Σ開倉保證金（均價 × 最大持倉量 ÷ 槓桿）
  const RET_BASIS = '保證金加權報酬率 = 該月已實現盈虧 ÷ 該月所有平倉單的開倉保證金合計（均價 × 最大持倉量 ÷ 槓桿）';
  const r1 = v => Math.round(v * 10) / 10;
  const pctPill = (v, title) => `<span class="nb ${cls(v)}" title="${esc(title)}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
  function buildMonthNav() {
    const years = {};
    X.monthly.forEach(m => (years[m.month.slice(0, 4)] = years[m.month.slice(0, 4)] || []).push(m));
    document.getElementById('monthNav').innerHTML = Object.keys(years).sort().reverse().map(y => {
      const ms = years[y], tot = r1(ms.reduce((a, m) => a + r1(m.retPct), 0)), totPnl = ms.reduce((a, m) => a + m.pnl, 0);
      return `<div class="sidebar-group"><div class="sidebar-group-row"><span class="sidebar-group-label">${y} 月份報告</span>` +
        pctPill(tot, `${y} 總和 = 各月百分比相加（${ms.map(m => `${+m.month.slice(5)}月 ${r1(m.retPct) > 0 ? '+' : ''}${r1(m.retPct).toFixed(1)}%`).join(' + ')}）\n合計已實現盈虧 ${sMoney(totPnl)}\n${RET_BASIS}`) + `</div>` +
        ms.slice().reverse().map(m => `<div class="nav-item" data-route="m-${m.month}"><span class="nav-item-label">${+m.month.slice(5)} 月</span>${pctPill(r1(m.retPct), `${m.month.replace('-', '/')} 已實現盈虧 ${sMoney(m.pnl)} ÷ 開倉保證金 ${money(m.margin)}（${m.count} 筆）\n${RET_BASIS}`)}</div>`).join('') +
        `</div>`;
    }).join('');
  }
  const sidebar = document.getElementById('sidebar'), backdrop = document.getElementById('backdrop');
  const closeMenu = () => { sidebar.classList.remove('open'); backdrop.classList.remove('show'); };
  document.getElementById('menuBtn').onclick = () => { sidebar.classList.toggle('open'); backdrop.classList.toggle('show'); };
  backdrop.onclick = closeMenu;
  sidebar.addEventListener('click', e => { const it = e.target.closest('.nav-item'); if (it) { location.hash = it.dataset.route; closeMenu(); } });
  main.addEventListener('click', e => { const b = e.target.closest('#segDs button'); if (!b || b.dataset.ds === dsKey) return; setDataset(b.dataset.ds); route(true); });
  setDataset(dsKey);

  // ---------- overview ----------
  function overview() {
    const P = D.public, V = D.private, pp = P.performance, vp = V.performance;
    const aum = +P.detail.aumAmount + +V.detail.aumAmount;
    main.innerHTML = `
      <div class="page-title">總覽</div>
      <div class="page-sub">${DS_LABELS[dsKey]} · 平倉明細 ${S.count} 筆（${fmtD(S.firstOpen)} — ${fmtD(S.lastClose)}，時間皆為 UTC+8）</div>
      ${dsBar()}${histNotice()}
      <div class="grid kpis">
        ${kpi('公域 90D ROI', pct(pp['90D'].roi), `盈虧 ${sMoney(pp['90D'].pnl)}`, cls(pp['90D'].roi))}
        ${kpi('公域 30D ROI', pct(pp['30D'].roi), `盈虧 ${sMoney(pp['30D'].pnl)}`, cls(pp['30D'].roi))}
        ${kpi('公域 7D ROI', pct(pp['7D'].roi), `盈虧 ${sMoney(pp['7D'].pnl)}`, cls(pp['7D'].roi))}
        ${kpi('累計平倉盈虧', sMoney(S.pnl), `平均每筆 ${sMoney(S.avgPnl)}`, cls(S.pnl))}
        ${kpi('總勝率（平倉）', num(S.winRate, 1) + '%', `${S.wins} 勝 / ${S.losses} 負 · 幣安公域訂單勝率 90D ${num(pp['90D'].winRate, 1)}%`)}
        ${kpi('總平倉筆數', S.count, Object.entries(X.trades.reduce((a, t) => (a[t.src] = (a[t.src] || 0) + 1, a), {})).map(([k, v]) => `${(SRC_TAG[k] || [k])[0]} ${v}`).join(' · '))}
        ${kpi('最大單筆虧損', S.maxLoss < 0 ? sMoney(S.maxLoss) : '無虧損單', (() => { const t = X.trades.find(t => t.key === S.maxLossTrade); return t && S.maxLoss < 0 ? `${sym(t.symbol)} ${t.side === 'Long' ? '多' : '空'} · ${fmtD(t.closed)} · ${(SRC_TAG[t.src] || [t.src])[0]}` : '本範圍全部平倉皆獲利'; })(), S.maxLoss < 0 ? 'neg' : '')}
        ${kpi('最大回撤 30D / 90D', `${num(pp['30D'].mdd)}% / ${num(pp['90D'].mdd)}%`, '幣安官方 MDD', 'neg')}
        ${kpi('平均持倉時間', dur(S.avgHoldMin), `中位數 ${dur(S.medianHoldMin)}`)}
        ${kpi('管理資金 (AUM)', '$' + num(aum, 0), `公域 $${num(P.detail.aumAmount, 0)} · 私域 $${num(V.detail.aumAmount, 0)}`)}
      </div>

      <div class="section-title">私域 vs 公域對照</div>
      <div class="card"><div class="tbl-wrap"><table class="cmp">
        <thead><tr><th>指標</th><th>私域（Tim 跟單）<br><small>${V.id}</small></th><th>公域<br><small>${P.id}</small></th></tr></thead>
        <tbody>
          ${['7D', '30D', '90D'].map(t => `<tr><td>${t} ROI</td><td class="${cls(vp[t].roi)}">${pct(vp[t].roi)}</td><td class="${cls(pp[t].roi)}">${pct(pp[t].roi)}</td></tr>`).join('')}
          ${['7D', '30D', '90D'].map(t => `<tr><td>${t} 盈虧 (USDT)</td><td class="${cls(vp[t].pnl)}">${sMoney(vp[t].pnl)}</td><td class="${cls(pp[t].pnl)}">${sMoney(pp[t].pnl)}</td></tr>`).join('')}
          ${['30D', '90D'].map(t => `<tr><td>${t} 最大回撤</td><td>${num(vp[t].mdd)}%</td><td>${num(pp[t].mdd)}%</td></tr>`).join('')}
          ${['30D', '90D'].map(t => `<tr><td>${t} 勝率</td><td>${num(vp[t].winRate, 1)}%（${vp[t].winOrders}/${vp[t].totalOrder}）</td><td>${num(pp[t].winRate, 1)}%（${pp[t].winOrders}/${pp[t].totalOrder}）</td></tr>`).join('')}
          <tr><td>帶單本金 marginBalance</td><td>$${num(V.detail.marginBalance)}</td><td>$${num(P.detail.marginBalance)}</td></tr>
          <tr><td>管理資金 AUM</td><td>$${num(V.detail.aumAmount, 0)}</td><td>$${num(P.detail.aumAmount, 0)}</td></tr>
          <tr><td>跟單人數</td><td>${V.detail.currentCopyCount} / ${V.detail.maxCopyCount}</td><td>${P.detail.currentCopyCount} / ${P.detail.maxCopyCount}</td></tr>
          <tr><td>跟單者總盈虧</td><td class="pos">${sMoney(+V.detail.copierPnl, 0)}</td><td class="pos">${sMoney(+P.detail.copierPnl, 0)}</td></tr>
          <tr><td>開始帶單</td><td>${fmtD(V.detail.startTime)}</td><td>${fmtD(P.detail.startTime)}</td></tr>
        </tbody></table></div>
        <div class="note">私域與公域由同一位帶單員同步下單（私域 ${fmtD(V.detail.startTime)} 才開始，所以 90D 數據與 30D 相同）；私域本金較小、只公開彙總績效，公域則提供完整逐筆平倉紀錄，本站的月度、幣種與持倉統計皆以公域明細計算。</div>
      </div>

      <div class="section-title">即時持倉狀態</div>
      <div class="card">${D.openPositions.length ? `<div class="tbl-wrap"><table><thead><tr><th>幣種</th><th>方向</th><th>數量</th><th>開倉均價</th><th>標記價格</th><th>未實現盈虧</th><th>槓桿</th></tr></thead><tbody>${D.openPositions.map(p => { const amt = +p.positionAmount; const side = p.positionSide === 'BOTH' ? (amt > 0 ? 'Long' : 'Short') : (p.positionSide === 'LONG' ? 'Long' : 'Short'); return `<tr><td><b>${sym(p.symbol)}</b></td><td><span class="tag ${side.toLowerCase()}">${side === 'Long' ? '多' : '空'}</span></td><td>${num(Math.abs(amt), 4)}</td><td>${num(+p.entryPrice, 4)}</td><td>${num(+p.markPrice, 4)}</td><td class="${cls(+p.unrealizedProfit)}">${sMoney(+p.unrealizedProfit)}</td><td>${p.leverage}x</td></tr>`; }).join('')}</tbody></table></div>`
        : D.positionShow === false || (D.positionShow == null && D.public.detail.positionShow === false) ? `<span class="hidden-badge">🔒 持倉已隱藏（僅跟單可見）</span><div class="note" style="margin-top:10px">帶單員已開啟隱藏倉位，幣安公開介面無法讀取未平倉明細；實際可能有持倉，跟單後才看得到。資料時間 ${esc(D.generatedAtText)}</div>`
        : `<span class="empty-badge">⏸ 目前無持倉</span><span style="margin-left:10px;color:var(--sub);font-size:12px">資料時間 ${esc(D.generatedAtText)}</span>`}</div>

      <div class="section-title">績效走勢</div>
      <div class="card"><div class="card-h"><span class="card-t">累計 ROI / 盈虧走勢（公域）</span>
        <span style="display:flex;gap:8px;flex-wrap:wrap"><span class="seg" id="segPort"><button data-v="public" class="on">公域</button><button data-v="private">私域</button></span><span class="seg" id="segType"><button data-v="ROI" class="on">ROI %</button><button data-v="PNL">盈虧 USDT</button></span><span class="seg" id="segRange"><button data-v="30D">30D</button><button data-v="90D" class="on">90D</button></span></span></div>
        <div class="chart-box"><canvas id="cTrend"></canvas></div></div>

      <div class="card" style="margin-top:14px"><div class="card-h"><span class="card-t">累計已實現盈虧曲線（逐筆平倉 · ${DS_LABELS[dsKey]}）</span></div><div class="chart-box"><canvas id="cCum"></canvas></div></div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><div class="card-h"><span class="card-t">各月已實現盈虧</span></div><div class="chart-box sm"><canvas id="cMonth"></canvas></div></div>
        <div class="card"><div class="card-h"><span class="card-t">各幣種已實現盈虧</span></div><div class="chart-box sm"><canvas id="cSym"></canvas></div></div>
      </div>
      <div class="card" style="margin-top:14px"><div class="card-h"><span class="card-t">幣種統計表</span></div><div class="tbl-wrap"><table class="cmp"><thead><tr><th>幣種</th><th>筆數</th><th>勝率</th><th>已實現盈虧</th><th>平均每筆</th><th>最大單筆</th><th>平均持倉</th></tr></thead><tbody>
        ${X.symbols.map(s => `<tr><td><b>${sym(s.symbol)}</b></td><td>${s.count}</td><td>${num(s.winRate, 1)}%</td><td class="${cls(s.pnl)}">${sMoney(s.pnl)}</td><td>${sMoney(s.avgPnl)}</td><td>${sMoney(s.maxWin)}</td><td>${dur(s.avgHoldMin)}</td></tr>`).join('')}
      </tbody></table></div></div>

      <div class="grid g2" style="margin-top:14px">
        <div class="card"><div class="card-h"><span class="card-t">多空筆數與盈虧</span></div><div class="chart-box sm"><canvas id="cSide"></canvas></div>
          <div class="note">做多 ${X.sides.Long.count} 筆 · ${sMoney(X.sides.Long.pnl)} · 勝率 ${num(X.sides.Long.winRate, 1)}%　｜　做空 ${X.sides.Short.count} 筆 · ${sMoney(X.sides.Short.pnl)} · 勝率 ${num(X.sides.Short.winRate, 1)}%</div></div>
        <div class="card"><div class="card-h"><span class="card-t">持倉時間分佈</span></div><div class="chart-box sm"><canvas id="cHold"></canvas></div></div>
      </div>`;

    // trend chart
    const st = { port: 'public', type: 'ROI', range: '90D' };
    const trend = mk('cTrend', { type: 'line', data: { labels: [], datasets: [{ data: [], borderColor: BLUE, backgroundColor: 'rgba(26,86,219,.08)', fill: true, tension: .25, pointRadius: 0, borderWidth: 2 }] },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => st.type === 'ROI' ? pct(c.raw) : sMoney(c.raw) } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: '#f1f2f4' } } } } });
    const drawTrend = () => {
      const pts = D[st.port].charts[`${st.type}_${st.range}`] || [];
      trend.data.labels = pts.map(p => fmtMD(p[0]));
      trend.data.datasets[0].data = pts.map(p => p[1]);
      trend.update();
      main.querySelector('#cTrend').closest('.card').querySelector('.card-t').textContent = `累計 ${st.type === 'ROI' ? 'ROI (%)' : '盈虧 (USDT)'} 走勢（${st.port === 'public' ? '公域' : '私域'} · ${st.range}）`;
    };
    [['segPort', 'port'], ['segType', 'type'], ['segRange', 'range']].forEach(([id, key]) => {
      document.getElementById(id).onclick = e => { const b = e.target.closest('button'); if (!b) return; st[key] = b.dataset.v; b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawTrend(); };
    });
    drawTrend();

    const cumT = X.trades.slice().sort((a, b) => a.closed - b.closed); let acc = 0;
    const cumPts = cumT.map(t => (acc += t.pnl, +acc.toFixed(2)));
    mk('cCum', { type: 'line', data: { labels: cumT.map(t => fmtMD(t.closed)), datasets: [{ data: cumPts, borderColor: BLUE, backgroundColor: 'rgba(26,86,219,.08)', fill: true, tension: .15, borderWidth: 2,
      pointRadius: cumT.map(t => t.src === 'main_current' ? 0 : 2.5), pointBackgroundColor: cumT.map(t => t.src === 'alt_btc_history' ? '#d97706' : t.src === 'main_history' ? RED : BLUE) }] },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { title: c => { const t = cumT[c[0].dataIndex]; return `${fmtDT(t.closed)} · ${sym(t.symbol)} ${t.side === 'Long' ? '多' : '空'} · ${(SRC_TAG[t.src] || [t.src])[0]}`; }, label: c => `單筆 ${sMoney(cumT[c.dataIndex].pnl)} · 累計 ${sMoney(c.raw)}` } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: '#f1f2f4' } } } } });
    mk('cMonth', barCfg(X.monthly.map(m => m.month.replace('-', '/')), X.monthly.map(m => +m.pnl.toFixed(2))));
    mk('cSym', barCfg(X.symbols.map(s => sym(s.symbol)), X.symbols.map(s => +s.pnl.toFixed(2)), { indexAxis: 'y', scales: { x: { grid: { color: '#f1f2f4' } }, y: { grid: { display: false } } } }));
    mk('cSide', { type: 'bar', data: { labels: ['做多 Long', '做空 Short'], datasets: [
      { label: '筆數', data: [X.sides.Long.count, X.sides.Short.count], backgroundColor: 'rgba(26,86,219,.75)', yAxisID: 'y', borderRadius: 4, maxBarThickness: 46 },
      { label: '已實現盈虧 (USDT)', data: [+X.sides.Long.pnl.toFixed(2), +X.sides.Short.pnl.toFixed(2)], backgroundColor: 'rgba(14,159,110,.75)', yAxisID: 'y1', borderRadius: 4, maxBarThickness: 46 }] },
      options: { plugins: { legend: { position: 'bottom' } }, scales: { x: { grid: { display: false } }, y: { position: 'left', grid: { color: '#f1f2f4' }, title: { display: true, text: '筆數' } }, y1: { position: 'right', grid: { display: false }, title: { display: true, text: 'USDT' } } } } });
    mk('cHold', { type: 'bar', data: { labels: X.holdDist.map(h => h.label), datasets: [
      { label: '筆數', data: X.holdDist.map(h => h.count), backgroundColor: 'rgba(26,86,219,.75)', yAxisID: 'y', borderRadius: 4, maxBarThickness: 40 },
      { type: 'line', label: '盈虧 (USDT)', data: X.holdDist.map(h => +h.pnl.toFixed(2)), borderColor: GREEN, backgroundColor: GREEN, yAxisID: 'y1', tension: .3 }] },
      options: { plugins: { legend: { position: 'bottom' } }, scales: { x: { grid: { display: false } }, y: { grid: { color: '#f1f2f4' }, title: { display: true, text: '筆數' } }, y1: { position: 'right', grid: { display: false }, title: { display: true, text: 'USDT' } } } } });
  }

  // ---------- simulator ----------
  const simState = { capital: 7000, share: 15, mult: 1, slip: 5, port: 'private', range: '30D' };
  function simulator() {
    main.innerHTML = `
      <div class="page-title">跟單試算</div>
      <div class="page-sub">以幣安官方歷史績效（固定比率跟單）換算，已扣收益分潤與滑點折扣；歷史績效不代表未來報酬。</div>
      <div class="card"><div class="grid form">
        <div><label>投入本金 (USDT)</label><input type="number" id="iCap" min="0" step="100" value="${simState.capital}"></div>
        <div><label>收益分潤比例 (%)</label><input type="number" id="iShare" min="0" max="100" step="1" value="${simState.share}"></div>
        <div><label>跟單倍率 (x)</label><input type="number" id="iMult" min="0" step="0.1" value="${simState.mult}"></div>
        <div><label>滑點折扣估算 (%)</label><input type="number" id="iSlip" min="0" max="100" step="1" value="${simState.slip}"></div>
        <div><label>績效來源</label><select id="iPort"><option value="private">私域（Tim 跟單）</option><option value="public">公域</option></select></div>
      </div></div>
      <div class="section-title">預估淨收益</div>
      <div class="grid kpis" id="simCards"></div>
      <div class="warn" id="simWarn"></div>
      <div class="section-title">模擬資金曲線</div>
      <div class="card"><div class="card-h"><span class="card-t" id="simTitle"></span><span class="seg" id="segSim"><button data-v="30D">30D</button><button data-v="90D">90D</button></span></div>
        <div class="chart-box"><canvas id="cSim"></canvas></div>
        <div class="note">曲線以幣安每日累計 ROI 序列 × 本金 × 跟單倍率換算，獲利部分再扣滑點折扣與分潤（簡化估算，實際分潤依幣安結算週期與高水位計算）。</div></div>`;
    document.getElementById('iPort').value = simState.port;
    const sim = mk('cSim', { type: 'line', data: { labels: [], datasets: [
      { label: '模擬淨值 (USDT)', data: [], borderColor: BLUE, backgroundColor: 'rgba(26,86,219,.08)', fill: true, tension: .25, pointRadius: 0, borderWidth: 2 },
      { label: '投入本金', data: [], borderColor: '#9ca3af', borderDash: [5, 5], pointRadius: 0, borderWidth: 1 }] },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}：${money(c.raw)}` } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: '#f1f2f4' } } } } });
    const netGain = (gross) => gross > 0 ? gross * (1 - simState.slip / 100) * (1 - simState.share / 100) : gross * (1 + simState.slip / 100);
    const calc = () => {
      simState.capital = Math.max(0, +document.getElementById('iCap').value || 0);
      simState.share = Math.min(100, Math.max(0, +document.getElementById('iShare').value || 0));
      simState.mult = Math.max(0, +document.getElementById('iMult').value || 0);
      simState.slip = Math.min(100, Math.max(0, +document.getElementById('iSlip').value || 0));
      simState.port = document.getElementById('iPort').value;
      const perf = D[simState.port].performance, base = simState.capital * simState.mult;
      let cards = '';
      ['7D', '30D', '90D'].forEach(t => {
        const g = base * perf[t].roi / 100, n = netGain(g);
        cards += kpi(`近 ${t} 績效換算淨收益`, sMoney(n), `歷史 ROI ${pct(perf[t].roi)} → 淨報酬 ${pct(simState.capital ? n / simState.capital * 100 : 0)}`, cls(n));
      });
      const mdd = Math.max(perf['30D'].mdd, perf['90D'].mdd), ddAmt = base * mdd / 100;
      cards += kpi('歷史最大回撤金額', '-' + money(ddAmt), `MDD ${num(mdd)}% × 本金 × ${simState.mult}x`, 'neg');
      cards += kpi('建議總止損參考', money(ddAmt * 1.25, 0) + ' ~ ' + money(ddAmt * 1.5, 0), '約為歷史 MDD 的 1.25～1.5 倍');
      document.getElementById('simCards').innerHTML = cards;
      document.getElementById('simWarn').innerHTML = `⚠️ ${simState.port === 'private' ? '私域' : '公域'}歷史最大回撤 ${num(mdd)}%：以 ${money(simState.capital, 0)} × ${simState.mult}x 計算，中途可能浮虧約 <b>${money(ddAmt, 0)}</b>。止損總額若設太窄，正常回調就可能被強制平倉出場；若不設止損，極端行情需自行監控。`;
      const pts = D[simState.port].charts['ROI_' + simState.range] || [];
      sim.data.labels = pts.map(p => fmtMD(p[0]));
      sim.data.datasets[0].data = pts.map(p => +(simState.capital + netGain(base * p[1] / 100)).toFixed(2));
      sim.data.datasets[1].data = pts.map(() => simState.capital);
      sim.update();
      document.getElementById('simTitle').textContent = `模擬淨值曲線（${simState.port === 'private' ? '私域' : '公域'} · ${simState.range} · 本金 ${money(simState.capital, 0)}）`;
      document.querySelectorAll('#segSim button').forEach(b => b.classList.toggle('on', b.dataset.v === simState.range));
    };
    main.querySelectorAll('input,select').forEach(el => el.addEventListener('input', calc));
    document.getElementById('segSim').onclick = e => { const b = e.target.closest('button'); if (b) { simState.range = b.dataset.v; calc(); } };
    calc();
  }

  // ---------- monthly ----------
  function monthly(key) {
    const M = X.monthly.find(m => m.month === key);
    if (!M) { main.innerHTML = `<div class="page-title">${key.slice(0, 4)} 年 ${+key.slice(5)} 月 報告</div>${dsBar()}<div class="card" style="margin-top:14px">「${DS_LABELS[dsKey]}」範圍內本月沒有平倉紀錄。</div>`; return; }
    const trades = X.trades.filter(t => t.month === key);
    const syms = [...new Set(trades.map(t => t.symbol))].sort();
    // 與側欄一致的保證金加權報酬率：Σ盈虧 ÷ Σ開倉保證金（均價 × 最大持倉量 ÷ 槓桿）
    const tPct = t => t.margin > 0 ? t.pnl / t.margin * 100 : (Number.isFinite(t.roi) ? t.roi : null);
    const grpPct = ts => { const mg = ts.reduce((a, t) => a + (t.margin > 0 ? t.margin : 0), 0); return mg > 0 ? ts.reduce((a, t) => a + (t.margin > 0 ? t.pnl : 0), 0) / mg * 100 : null; };
    const pTxt = v => v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
    const pSpan = v => `<span class="${v == null ? '' : cls(v)}">${pTxt(v)}</span>`;
    const monthPct = r1(M.retPct);
    const totMargin = trades.reduce((a, t) => a + (t.margin > 0 ? t.margin : 0), 0);
    const ofMargin = v => totMargin > 0 ? v / totMargin * 100 : null;
    const winsT = trades.filter(t => t.pnl > 0), lossT = trades.filter(t => t.pnl <= 0);
    const gw = winsT.reduce((a, t) => a + t.pnl, 0), gl = lossT.reduce((a, t) => a + t.pnl, 0);
    const avgW = winsT.length ? gw / winsT.length : 0, avgL = lossT.length ? gl / lossT.length : 0;
    const ratio = (a, b) => b < 0 ? num(a / -b, 2) : (a > 0 ? '∞' : '—');
    const rr = ratio(avgW, avgL), pf = ratio(gw, gl);
    const noLossNote = lossT.length ? '' : '本月無虧損單';
    const bestT = trades.reduce((a, t) => !a || t.pnl > a.pnl ? t : a, null), worstT = trades.reduce((a, t) => !a || t.pnl < a.pnl ? t : a, null);
    const tDesc = t => `${sym(t.symbol)} ${t.side === 'Long' ? '多' : '空'} · ${pTxt(tPct(t))} / ${sMoney(t.pnl)}`;
    const winShare = gw - gl > 0 ? gw / (gw - gl) * 100 : 0, lossShare = gw - gl > 0 ? -gl / (gw - gl) * 100 : 0;
    const L = trades.filter(t => t.side === 'Long').length, Sh = trades.length - L;
    const symCnt = Object.entries(trades.reduce((a, t) => (a[t.symbol] = (a[t.symbol] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1]);
    const row = (k, v, c = '') => `<div class="st-row"><span>${k}</span><b class="${c}">${v}</b></div>`;
    const bar = (label, v, color) => `<div class="hb-row"><div class="hb-top"><span>${label}</span><b>${num(v, 1)}%</b></div><div class="hb-track"><div class="hb-fill" style="width:${Math.max(0, Math.min(100, v))}%;background:${color}"></div></div></div>`;
    main.innerHTML = `
      <div class="page-title">${key.slice(0, 4)} 年 ${+key.slice(5)} 月 報告</div>
      <div class="page-sub">依平倉時間 (UTC+8) 歸屬月份 · ${DS_LABELS[dsKey]} · 報酬率 % ＝ 盈虧 ÷ 開倉保證金（均價 × 最大持倉量 ÷ 槓桿）</div>
      ${dsBar()}${trades.some(t => t.src !== 'main_current') ? histNotice() : ''}
      <div class="grid kpis7">
        <div class="card kpi-primary"><div class="kpi-label">淨利潤</div><div class="kpi-val">${pTxt(monthPct)}</div><div class="kpi-usd">${sMoney(M.pnl)}</div><div class="kpi-foot">開倉保證金 ${money(totMargin, 0)}</div></div>
        ${kpi('勝率', num(M.winRate, 2) + '%', `${winsT.length} 勝 / ${lossT.length} 負`)}
        ${kpi('盈虧比 R:R', rr, lossT.length ? '平均獲利 ÷ 平均虧損' : noLossNote)}
        ${kpi('獲利因子 PF', pf, lossT.length ? '總獲利 ÷ 總虧損' : noLossNote)}
        ${kpi('總單數', `${M.count} 筆`, `${syms.length} 個幣種`)}
        ${kpi('獲利 / 虧損', `<span class="pos">${winsT.length}</span> / <span class="neg">${lossT.length}</span>`, '筆數')}
        ${kpi('平均持倉時間', dur(M.avgHoldMin), `中位數 ${dur(M.medianHoldMin)}`)}
      </div>
      <div class="grid mid2">
        <div class="card"><div class="card-h"><span class="card-t">損益統計明細</span></div>
          ${row('總獲利（獲利單合計）', `${sMoney(gw)}（${pTxt(ofMargin(gw))}）`, 'pos')}
          ${row('總虧損（虧損單合計）', lossT.length ? `${sMoney(gl)}（${pTxt(ofMargin(gl))}）` : '$0.00（0.0%）', lossT.length ? 'neg' : '')}
          ${row('淨利潤', `${sMoney(M.pnl)}（${pTxt(monthPct)}）`, cls(M.pnl))}
          <div class="st-sep"></div>
          ${row('平均每筆獲利', winsT.length ? sMoney(avgW) : '—', 'pos')}
          ${row('平均每筆虧損', lossT.length ? sMoney(avgL) : '—', lossT.length ? 'neg' : '')}
          ${row('盈虧比 (R:R)', rr)}
          ${row('獲利因子 (PF)', pf)}
          <div class="st-sep"></div>
          ${row('最佳交易', bestT ? tDesc(bestT) : '—', bestT ? cls(bestT.pnl) : '')}
          ${row('最差交易', worstT ? tDesc(worstT) : '—', worstT ? cls(worstT.pnl) : '')}
          <div class="st-sep"></div>
          ${bar('總獲利佔比', winShare, GREEN)}${bar('總虧損佔比', lossShare, RED)}${bar('本月勝率', M.winRate, BLUE)}
        </div>
        <div class="stack">
          <div class="card"><div class="card-h"><span class="card-t">勝率分佈</span></div>
            <div class="donut-wrap"><div class="donut"><canvas id="cWin"></canvas><div class="donut-c"><b>${num(M.winRate, 1)}%</b><span>勝率</span></div></div>
              <div class="donut-legend"><div><i style="background:${GREEN}"></i>獲利筆數 <b>${winsT.length}</b></div><div><i style="background:${RED}"></i>虧損筆數 <b>${lossT.length}</b></div><div class="muted">共 ${trades.length} 筆</div></div></div></div>
          <div class="card"><div class="card-h"><span class="card-t">多空方向</span></div>
            <div class="ls-row"><div><span class="tag long">多 / LONG</span> <b>${L}</b> 筆</div><div><b>${Sh}</b> 筆 <span class="tag short">空 / SHORT</span></div></div>
            <div class="ls-bar"><div style="width:${trades.length ? L / trades.length * 100 : 0}%;background:${GREEN}"></div><div style="flex:1;background:${RED}"></div></div>
            <div class="ls-row muted"><span>多單 ${num(trades.length ? L / trades.length * 100 : 0, 1)}%</span><span>空單 ${num(trades.length ? Sh / trades.length * 100 : 0, 1)}%</span></div></div>
          <div class="card"><div class="card-h"><span class="card-t">最多交易幣種</span></div>
            <div class="chips">${symCnt.map(([k, v]) => `<span class="chip">${sym(k)} <b>${v}</b></span>`).join('')}</div></div>
        </div>
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><div class="card-h"><span class="card-t">每日已實現盈虧</span></div><div class="chart-box sm"><canvas id="cDay"></canvas></div></div>
        <div class="card"><div class="card-h"><span class="card-t">各幣種盈虧</span></div><div class="chart-box sm"><canvas id="cMSym"></canvas></div></div>
      </div>
      <div class="section-title">完整交易紀錄</div>
      <div class="card"><div class="card-h"><span class="card-t" id="tCount"></span><div class="filters">
        <select id="fSym"><option value="">全部幣種</option>${syms.map(s => `<option value="${s}">${sym(s)}</option>`).join('')}</select>
        ${[...new Set(trades.map(t => t.src))].length > 1 ? `<select id="fSrc"><option value="">全部來源</option>${[...new Set(trades.map(t => t.src))].map(k => `<option value="${k}">${(SRC_TAG[k] || [k])[0]}</option>`).join('')}</select>` : ''}
        <select id="fSide"><option value="">全部方向</option><option value="Long">做多</option><option value="Short">做空</option></select></div></div>
        <div class="tbl-wrap"><table><thead><tr><th>#</th><th>來源</th><th>開倉 / 平倉時間 (UTC+8)</th><th>幣種</th><th>方向</th><th class="r">開倉均價</th><th class="r">平倉均價</th><th class="r">已實現盈虧 USDT</th><th class="r">報酬率 %</th><th>持倉時長</th></tr></thead><tbody id="tBody"></tbody></table></div></div>`;
    mk('cWin', { type: 'doughnut', data: { labels: ['獲利', '虧損'], datasets: [{ data: [winsT.length, lossT.length], backgroundColor: [GREEN, RED], borderWidth: 0 }] }, options: { cutout: '72%', plugins: { legend: { display: false } } } });
    const dayPct = M.daily.map(d => grpPct(trades.filter(t => t.day === d[0])));
    const symPct = M.symbols.map(s => grpPct(trades.filter(t => t.symbol === s[0])));
    const tip = arr => ({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${sMoney(c.raw)}（${pTxt(arr[c.dataIndex])}）` } } } });
    mk('cDay', barCfg(M.daily.map(d => d[0].slice(5).replace('-', '/')), M.daily.map(d => +d[1].toFixed(2)), tip(dayPct)));
    mk('cMSym', barCfg(M.symbols.map(s => sym(s[0])), M.symbols.map(s => +s[1].toFixed(2)), Object.assign(tip(symPct), { indexAxis: 'y', scales: { x: { grid: { color: '#f1f2f4' } }, y: { grid: { display: false } } } })));
    const pdp = v => v >= 100 ? 2 : v >= 1 ? 4 : 6;
    const render = () => {
      const fs = document.getElementById('fSym').value, fd = document.getElementById('fSide').value;
      const fsrc = (document.getElementById('fSrc') || {}).value || '';
      const rows = trades.filter(t => (!fs || t.symbol === fs) && (!fd || t.side === fd) && (!fsrc || t.src === fsrc));
      const tot = rows.reduce((a, t) => a + t.pnl, 0), gp = grpPct(rows);
      document.getElementById('tCount').innerHTML = `${rows.length} 筆 · 合計 <span class="${cls(tot)}">${sMoney(tot)}</span>${rows.length ? `<span class="${gp == null ? '' : cls(gp)}">（${pTxt(gp)}）</span>` : ''}`;
      document.getElementById('tBody').innerHTML = rows.map((t, n) => `<tr><td class="muted">${n + 1}</td><td>${srcTag(t.src)}</td><td class="dt">${fmtDT(t.opened)}<br><span class="muted">${fmtDT(t.closed)}</span></td><td><b>${sym(t.symbol)}</b></td><td><span class="tag ${t.side === 'Long' ? 'long' : 'short'}">${t.side === 'Long' ? '多' : '空'}</span></td><td class="r">${num(t.avgCost, pdp(t.avgCost))}</td><td class="r">${num(t.avgClose, pdp(t.avgClose))}</td><td class="r ${cls(t.pnl)}"><b>${sMoney(t.pnl)}</b></td><td class="r" title="${t.margin > 0 ? `${sMoney(t.pnl)} ÷ 開倉保證金 ${money(t.margin)}（${t.leverage}x）` : '幣安 roi 欄位'}">${pSpan(tPct(t))}</td><td>${dur(t.holdMin)}</td></tr>`).join('') || '<tr><td colspan="10" style="text-align:center;color:#6b7280">無符合條件的交易</td></tr>';
    };
    document.getElementById('fSym').onchange = render;
    document.getElementById('fSide').onchange = render;
    if (document.getElementById('fSrc')) document.getElementById('fSrc').onchange = render;
    render();
  }

  // ---------- router ----------
  function route(keepScroll) {
    const r = (location.hash || '#overview').slice(1);
    killCharts();
    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.route === r || (r === '' && n.dataset.route === 'overview')));
    if (r === 'sim') simulator();
    else if (r.startsWith('m-')) monthly(r.slice(2));
    else { overview(); document.querySelector('.nav-item[data-route="overview"]').classList.add('active'); }
    if (keepScroll !== true) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => route());
  route();
})();
