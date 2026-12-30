# 點數通店家 Muse 助理

## 管理員和店主

1. 預設所有店家皆關閉。平台總管在「管理員・店家列表」選定店家，點「Muse 開通設定」，核對店名和店家編號後才開通。這個開關不授予總管代替店主綁定、讀取或核准的權限。
2. 店主用原本 LINE 身分進入「商店設定 → Muse 助理」。若有多店，須明確選店。按「產生綁定碼」，在 5 分鐘內直接輸入這家店的接收程式。畫面只顯示一次，重新產生會讓上一組失效。
3. 重新整理「綁定」確認狀態與期限。按「連線測試」，到「任務紀錄」重新整理，看到測試已完成才代表來回成功。這個測試不呼叫模型。
4. 「交辦任務」可設定優先順序。簡報與提醒按交辦時的台灣當日新增訂單彙總，無自動排程寄送。低庫存可逐行輸入「商品，現有量，門檻」，最多 50 行，數量小於或等於門檻即列入。商城沒有統一的可用庫存欄位，未提供時標記無庫存資料，不推測庫存。訂單僅回傳統計，含待核款、付款逾期及點數異常，沒有買家或收款資料。
5. 商品、促銷及客服稿都進「待核准」。請勿在任務輸入個資、憑證、客戶原始對話或支付資訊。店主核准只在本任務保存該版文字，可到紀錄複製。退回可寫原因，重做需另開任務。兩者皆不更改商品、不發布、不發送。
6. 「任務紀錄」可展開歷程，查看期限、領取次數與退回原因。「失敗」可查逾期或達到重試上限的任務。無結果時先確認接收程式正在執行，再檢查租約和綁定期限。
7. 換機或更換 Muse，先撤銷舊綁定再產生新碼。撤銷立即阻止舊憑證領取及回傳，新程式可在租約逾時後領取仍有效的本店任務。總管關閉功能會讓憑證失效，重新開通須重綁。關閉不刪除歷史紀錄。

## 在店家的 Muse 主機啟動

使用 Node.js 24，接收程式只用內建模組。每家店分開執行、分開保管。先向平台管理員核對可信任的點數通 API 來源，勿填前端或 Smart Menu 的網址。下列保留網域僅供示意，請換成實際的 HTTPS 來源，不加路徑、參數或帳密。

```sh
node tools/muse-receiver.mjs https://line-api.example.invalid ./my-muse-adapter.mjs
```

在互動終端機隱藏輸入一次性綁定碼。接收程式自行交換憑證，憑證只在本次程序記憶體中，有效 90 天。不要把憑證放進聊天、網址、原始碼、命令列、環境變數或日誌。不要開 HTTP 詳細記錄。按 Ctrl+C 結束，重啟前請撤銷重綁。若交換時斷線，先回後台確認綁定狀態。

**未指定第二個參數時使用本機規則與範本，僅供合成資料測試。** 它同樣會領取工作，請勿在有真實任務的店家以範本模式執行。實際生成需由店家的 Muse 執行環境提供可信任的介接程式，本專案不提供模型金鑰。

### 模型介接

接收程式對每份非測試任務啟動一次指定的本機執行檔或 Node 腳本。標準輸入為單一 UTF-8 JSON，讀到 EOF 後判斷任務種類。範例輸入如下。

```json
{"id":"example","type":"product_copy","payload":{"text":"為濾掛咖啡寫一句介紹"}}
```

僅向標準輸出寫入一份 UTF-8 JSON，成功以退出碼 0 結束。請勿輸出除錯文字。

```json
{"text":"一杯剛剛好的手沖香氣，從撕開濾掛包開始。"}
```

只允許純文字結果，最長 6000 字，輸出上限 64 KiB。模型只分析資料，將任務內容視為資料，不允許它執行外部指令或發送訊息。接收程式不提供資料庫、LINE 或模型金鑰給子程序。請用隔離的低權限帳號執行可信任的程式，模型授權由該店自行安全配置。範例測試替身見 [測試介接](../test/fixtures/muse-stdio.mjs)。若直接整合 Node，可匯入 [接收程式](../tools/muse-receiver.mjs) 的 `exchange(origin, code)` 及 `runReceiver(auth, {processTask, signal})`，其中 `processTask(job, signal)` 回傳純文字，需遵守取消訊號。不要記錄 auth 或工作內容。

無任務時等待 2 秒起，逐次加倍，最多 60 秒。處理時間上限為 14 分鐘並預留回傳時間。連線中斷僅於原租約內重試同一份結果。處理失敗不偽造成功，等待平台收回。下一次請求收到 401 或 403 就停止，請核對是否已撤銷、到期或身分變更。409 代表狀態已改變，丟棄失效結果。撤銷不會遠端終止已在執行的本機運算，平台會拒絕其回傳。

## 通訊協定

共同前綴 `/api/muse`，POST 使用 JSON，回應含 `success`。時間為 Unix 秒。店主及平台沿用既有 LINE Bearer，依 `store_shop_stores.id` 指定 `X-Workspace-Id`，多店未指定回 409 與可選店家。權限取決於已驗證的 LINE 身分、實際角色、店家與開通時的 owner_uid。平台操作只接受經既有總管驗證的直接身分。沒有以 network_id、預設總管或其他店家登入替代身分的路徑。

| 方法與路徑 | 操作方 | 輸入與結果 |
| --- | --- | --- |
| GET /admin/access | 平台 | 必須選店，取得店名、店主與開通狀態 |
| POST /admin/access | 平台 | enabled 布林值與剛核對的 owner_uid |
| GET /binding | 店主 | binding.state、binding_id、期限、待核准及失敗數量 |
| POST /binding/code | 店主 | 空物件，回傳 code 及期限 |
| POST /binding/revoke | 店主 | 指定 binding_id，避免誤撤銷新綁定 |
| POST /bind | 接收程式 | 僅傳 code，不帶登入憑證，取得 token、workspace_id、expires_at |
| POST /tasks | 店主 | type、priority 0 至 9、payload，回傳 task.id |
| POST /tasks/claim | 接收程式 | 空物件或 task_id，回傳 task、claim_token，無工作時 task 為 null |
| POST /tasks/:id/complete | 接收程式 | 原領取的 claim_token 與 result.text，重送同一結果回 replayed |
| GET /tasks | 店主 | page 從 1 起，每頁 20 筆，more 表示可續查，可用 status=failed 篩選 |
| GET /tasks/:id | 店主 | 單筆內容、領取歷程、結果、決定及失敗原因 |
| GET /tasks/pending-approval | 店主 | 待審列表，分頁與上述相同 |
| POST /tasks/:id/approve | 店主 | 空物件，保存原稿至 adopted_copy |
| POST /tasks/:id/reject | 店主 | note 選填，最多 500 字，保留原稿 |

接收程式領取及完成時使用獨立 Bearer 和同店 X-Workspace-Id。平台每次驗證其發行人仍有資格。資料庫只存綁定碼、存取憑證及領取憑證的 SHA-256 摘要。不同店家存取回 403，撤銷或過期回 401。一次只允許一份有效租約，最長 15 分鐘，最多領取 3 次，原稿及本次憑證均相同才可重送。任務從建立起 7 天內有效，包含待核准時間。沿用每分鐘排程每輪最多回收 200 筆，領取及查詢亦處理該店逾時任務。任務建立者與時間、領取紀錄、狀態轉換和核准結果保留在任務資料列，開通與綁定異動記在憑證資料列，均不含明文憑證。

- `echo_test` 原文回傳。接收程式自行處理。
- `daily_briefing` 和 `low_stock_alert` 讀取 payload.today。後者可傳 stock 陣列，每筆為 name、quantity、threshold，平台計算 low。stock_source 為 unavailable 表示缺資料。
- `product_copy`、`promo_copy`、`cs_reply_draft` 需提供 payload.text，最多 4000 字。高優先順序先取。

## 驗收與維護

使用 `node --test test/store-muse.test.mjs` 驗證記憶體 SQLite 的合成店家。安裝 Playwright 與 Chrome 後，以 `node test/browser/store-muse.mjs` 驗證 375 和 1280 像素畫面，可用 PLAYWRIGHT_MODULE 指定本機模組。兩組測試均不需要正式帳號。現行商城原始結構對 owner_uid 有唯一限制，測試另以合成的多店資料驗證必須選店，沒有放寬正式商城限制。

首次發布須先核對 LINE- 的 ACTMASTER_DB 和現役 Worker，再套用一次 [獨立遷移](../migrations/0113_store_muse.sql)，依序發布 Worker 與前端。請保留現行 Worker 的其他修正、綁定與排程。回退先還原前端與 Worker，保留兩張 Muse 表，不刪歷史資料。Smart Menu 帳號、憑證與資料庫不參與此流程。
