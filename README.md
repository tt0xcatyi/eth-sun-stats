# Eth孫滿倉 交易績效報告

幣安帶單員 Eth孫滿倉 的公域（`5221328836951983617`）／私域（`5300659356434760449`）跟單績效統計站。

- 網站：https://tt0xcatyi.github.io/eth-sun-stats/
- 資料：`scripts/fetch_data.py` 抓幣安公開 Copy Trading API（無需金鑰，僅用 Python 標準庫），輸出 `data.json` / `data.js`。
- 歷史專案：主號（`5221328836951983617`）與小號「Btc止损迟到」（`5309139702588308225`）已關閉的舊專案，以 `history: true` 抓取並永久歸檔於 `data/historical_archive.json`（只增不刪，避免幣安 ~120 天保留期到期後消失）。網站預設統計「全部（含主號＋小號歷史專案）」，可切換「僅主號（目前＋歷史）」或「僅主號目前專案」。
- 自動更新：`.github/workflows/update-data.yml` 每 2 小時執行一次，資料有變才 commit（含 `data/historical_archive.json`）。抓取失敗或明細為空時以非零結束，不覆寫舊資料。

本地預覽：`python3 scripts/fetch_data.py && python3 -m http.server`

> 僅為歷史績效統計，不構成投資建議。
