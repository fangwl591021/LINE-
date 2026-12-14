# 獎金報表契約（六端點＋確認流程＋已知限制）

本文件描述第 1 步補齊的六個報表後端端點。全部為唯讀查詢，只有正式確認會寫入獎金紀錄；任何端點都不建立對帳單、不確認成交、不核發或付款。金額皆為整數元（NT$），店家商城金額由分為單位換算（分／100）。

## 端點總覽

| 端點 | 方法 | 掛載位置 | 對照前端模組 |
| --- | --- | --- | --- |
| `/v1/partner-contracts/bonus-report` | GET | `worker/partner-bonus-v2.mjs`（`handlePartnerContracts`） | `js/modules/admin-bonus-report.js` |
| `/v1/partner-contracts/commission-ledger` | GET | `worker/partner-bonus-v2.mjs`（`handlePartnerContracts`） | `js/modules/admin-commission-ledger.js` |
| `/v1/admin/finance-report` | GET | `worker-entry.mjs`（journal handler 之後） | `js/modules/admin-operational-finance.js` |
| `/v1/admin/bonus-performance-date` | GET／POST | `worker-entry.mjs`（journal handler 之後） | `js/modules/admin-bonus-performance-date.mjs` |
| `/v1/admin/bonus-order-sequence` | GET／POST | `worker-entry.mjs`（journal handler 之後） | `js/modules/admin-bonus-order-sequence.mjs` |
| `/v1/admin/bonus-order-sequence-confirm` | POST | `worker/bonus-order-sequence.mjs` 內（`handleBonusOrderSequenceConfirm`） | `js/modules/admin-bonus-order-sequence.mjs` |
| `/v1/admin/bonus-order-sequence-confirm-status` | GET | 同上 | 同上 |
| `/v1/admin/bonus-order-sequence-confirm-cancel` | POST | 同上 | 同上 |
| `/v1/admin/bonus-release-control` | GET／POST | `worker-entry.mjs`（journal handler 之後） | `js/modules/admin-bonus-release-control.mjs` |

授權一律經 `authorizeStoreAdmin`（總管），並比對操作者目前 LINE 身分；排序、日期、確認寫入另受發布開關（`bonus_release_control_events`，空表視為關閉）管制，關閉時寫入回 `503 FEATURE_DISABLED`。

## 業績歸屬月份（共用規則，`worker/bonus-reporting.mjs`）

優先順序：(1) 成交確認 `facts_json` 的 `$.performanceReportingDate.month`；(2) 該訂單最新業績歸屬日期事件的月份，最新事件為撤回（`precision: 'none'`）時忽略舊月份；(3) `confirmed_at` 台北月；(4) `created_at` 台北月。無法推導時為 `null`，由各報表計入「待核對」，絕不以其他月份代填。

## 獎金報表（bonus-report）

查詢參數：`mode`（`summary`｜`details`，預設 `summary`）、`basis`（須為 `performance`）、`page`（≥1，預設 1）、`q`（會員姓名／編號／識別碼、訂單或流水編號）、`month`（業績歸屬月 `YYYY-MM`）、`status`（獎金狀態，空字串為不過濾）、`member`（受益人識別碼）。分頁 100 筆。

- `summary`：依受益人彙整，`rows` 為 `{memberId, memberName, memberNumber, count, statusAmounts}`，`total` 為會員數。
- `details`：逐筆流水，`rows` 為 `{memberId, memberName, memberNumber, bonusType, amount, status, orderId, txId, performanceMonth, createdAt, updatedAt, settledAt, note}`，`total` 為流水數。
- 回應一律含 `totals`（全篩選集依狀態彙整 `{status, count, amount}`）、`total`、`page`、`pageSize: 100`、`legacySource: false`。

## 傭金匯款總帳（commission-ledger）

查詢參數：`mode`（`summary`｜`awards`｜`payments`）、`page`、`q`、`month`、`member`。分頁 30 筆。

- `summary`：每位會員一列，含銀行資料（見下）、`awardCount`、`statusAmounts`、`paymentCount`、`paymentAmount`、`legacyPaymentCount: 0`、`legacyPaymentAmount: 0`、`historicalRoster`。`total` 為會員數。
- `awards`：傭金明細 `{memberId, memberName, memberNumber, buyerName, performanceMonth, bonusType, amount, status, orderId, txId, createdAt, settledAt}`。
- `payments`：匯款紀錄 `{memberId, memberName, memberNumber, paidAt, source: 'confirmed', amount, paymentRef, statementId, paymentId, recordedAt}`，來源皆為已登錄銀行付款（`partner_11510_payments` 經對帳單對應至受領人）。
- 回應一律含 `legacySource: false` 與 `unresolved: {awards, payments}`（受益人／受款人無法對應到 `users` 的筆數；該等筆數不列入各模式 rows，僅計數）。
- 銀行資料取自受益人最新已審核手簽申請（`full_applications`＋`full_application_reviews`，以 `signed_at` 最新者為準；`partner_applications` 僅於前者無可用銀行資料時備援）。僅「已審核（`accepted`）且銀行五欄（名稱、代碼、分行、戶名、帳號）完整」時回傳 `bank: {name, code, branch, holder, account}`；其餘狀態回 `bank: null` 並以 `bankWarning` 說明（無申請／待審核／已退件／資料不完整）。`bankStatus`／`bankReview` 為最新申請的審核狀態（`accepted`／`pending`／`rejected`），`bankSignedAt`、`bankApplicationId`、`applicationName`、`applicationUnit` 同步回傳。
- `historicalRoster`：有獎金流水但無任何 `partner_contract_enrollments` 紀錄者為 `true`（啟發式標示，非名冊來源；見已知限制 L3）。
- 銀行欄位、審核結果、申請編號及簽署資訊必須來自同一份申請。改用共創夥伴申請書時，須核對該份申請書本身的審核結果。已核准但銀行資料不完整時，總覽顯示紅字提醒。完整帳號預設只顯示末四碼。

## 營運財務報表（finance-report）

查詢參數：`month`（`YYYY-MM`，空字串為全部月份）、`page`（≥1）。訂單分頁 100 筆，匯出上限 5,000 筆由前端管制。

- 月份基準一律台北月：已收用 `paid_at`，待收用 `created_at`。
- `annual`：年費＋續約訂單（`tenant_annual_fee`／`tenant_renewal_fee`，台幣），`paid`（已收款，含稅 `gross_amount`）、`pending`（`pending_payment` 待收款）。
- `performance`：已收款且已有成交確認的年費／續約訂單（台幣），按業績歸屬月份歸屬；`count`、`amount`（含稅）。
- `commerce`：店家商城（`store_commerce_orders`），`paid`（已確認入帳，`received_cents`）、`reported`（買家已回報匯款，`total_cents`）、`pending`（尚未回報匯款，`total_cents`）。
- `bonus`：獎金流水依狀態彙整 `{status, count, amount}`；指定月份時按業績歸屬月份篩選。
- `payments`：`confirmed` 為已登錄銀行付款（`partner_11510_payments`，按 `paid_at` 台北月篩選），`legacy` 為 `{count: 0, amount: 0}`（舊月結來源未建立）。
- `trend`：指定月往前 6 個月（含指定月；未指定月時以目前台北月為準）的年費已收 `{month, count, amount}`。
- `orders`：年費＋續約訂單（台幣），`{orderId, buyerName, orderType, amount, paymentStatus, bonusStatus, createdAt, paidAt}`，`total`、`page`、`pageSize: 100`。
- `anomalies`：`annualMissingDate`（年費已收無 `paid_at` 或待收無 `created_at`）、`nonTwd`（非台幣年費筆數，已排除）、`commerceMissingDate`（店家已收無 `paid_at` 或待確認／待付無 `created_at`）、`paymentMissingDate`（匯款無 `paid_at`）、`legacyMissingDate: 0`、`performanceMissingMonth`（已確認業績無業績月份）、`bonusMissingMonth`（獎金流水無業績月份）。
- 回應為 `{success: true, data: {month, annual, performance, commerce, bonus, payments, anomalies, trend, orders}}`。

## 正式確認流程（bonus-order-sequence-confirm）

詳見 `docs/contracts/bonus-performance-date.md`「正式確認」一節。摘要：僅接受與最新預覽一致的 `previewToken`、版本與逐筆收款憑證；成功寫入 `status: 'review_required'` 的 `bonus_transactions` 與 `0107` 確認事件；不呼叫 `/deals/confirm`、不建對帳單、不付款。狀態查詢四態（`confirmed`／`cancelled`／`batch_confirmed`／`unresolved`）；取消已確認者回 `alreadyConfirmed` 且 `safeToRetryNew: false`，獎金紀錄保留。

## 已知限制

- L1 `legacySource: false`：舊月結資料來源尚未建立。總帳與財務報表的舊月結已付數字皆為 0；前端已有對應提示。舊月結來源建立後，須另步補上對應查詢與回歸測試。
- L2 銀行資料來源待部署前核對：依 `worker/hand-sign-application-definition.mjs`，`bank_*` 欄位定義於 partner 種申請書；正式環境的銀行資料可能存放於 `partner_applications` 或 `reward_applications`（現行簽署流程寫入表），而非 `full_applications`。本步以後者為主來源、以前者備援；部署前須以一筆真實申請書核對實際存放位置，必要時修正 `worker/commission-ledger.mjs` 的來源順序。
- L3 `historicalRoster` 為啟發式：僅表示「有獎金流水但無契約紀錄」，並非管理員確認的歷史經銷商名冊；名冊來源建立後應改為查名冊。
- L4 預覽 10 分鐘效期由前端計時器依其收到的預覽執行；後端重算預覽並以 `previewToken` 綁定內容、比對 `previewExpiresAt`，但因後端重算時的快照時間恆為當下，伺服器端效期檢查僅為縱深防禦，不得單獨依賴。
- L5 財務報表的 `pending` 僅計 `pending_payment`；其他未收款狀態（如取消、退款）不計入待收，亦不計入 `annualMissingDate` 之外的異常，須人工核對。
- L6 已確認獎金尚未銜接結算：正式確認建立的 `review_required` 獎金紀錄不會自動進入 `partner_11510_statements`；銜接方式為第 5 步的工作，不在本步處理。
- L7 三套獎金計算系統仍並存（舊 BV／左右區／14 天凍結、新 v2 未稅金額、115.10／115.11 續約級距）；本步不改任何計算規則，報表僅呈現既有 `bonus_transactions`。
