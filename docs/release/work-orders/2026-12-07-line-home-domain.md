# 點數通首頁自訂網域

- 起始及目前正式版本為 `7898b35406ea33d4f206086fbcd9b47b9146f3e1`，基準檢查通過。
- `line.smartmenu.tw` 使用獨立的靜態網站 Worker，從正式 GitHub Pages 提供同一版公開前端。舊網址、API、D1、點數、LINE Webhook，及 Smart Menu 主網域和既有商店子網域繼續使用現有路由。
- 新網域只允許既有公開網站檔案，向 GitHub Pages 讀取時排除登入查詢參數、Cookie 及授權標頭。
- 先確認兩個網址的首頁、登入參數、相關網頁資源及後端唯讀檢查，再用原 LINE Login 頻道確認主 LIFF app 的 Endpoint URL 切換。保留原 endpoint 作為回切值。
- 80 項限定測試通過。獨立 Worker 模擬部署確認無資料或 API 綁定。正式名稱為 `points-pass-line-web`。
