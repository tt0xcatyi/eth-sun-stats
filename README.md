# Eth孫滿倉 交易績效報告

幣安帶單員 Eth孫滿倉 的公域（`5221328836951983617`）／私域（`5300659356434760449`）跟單績效統計站。

- 網站：https://tt0xcatyi.github.io/eth-sun-stats/
- 資料：`scripts/fetch_data.py` 抓幣安公開 Copy Trading API（無需金鑰，僅用 Python 標準庫），輸出 `data.json` / `data.js`。
- 自動更新：`.github/workflows/update-data.yml` 每 2 小時執行一次，資料有變才 commit。抓取失敗或明細為空時以非零結束，不覆寫舊資料。

本地預覽：`python3 scripts/fetch_data.py && python3 -m http.server`

> 僅為歷史績效統計，不構成投資建議。
