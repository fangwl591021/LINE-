# 補齊六個缺失的獎金報表後端 handler

## 1. 變更摘要

| 項目 | 內容 |
| --- | --- |
| 日期 | 2026-12-11 |
| 需求來源 | LINE- 獎金系統修復第 1 步：前端六個報表模組已有請求，後端無對應 handler（main 4e2ebbe9 確認） |
| 目標功能 | 補 `GET /v1/partner-contracts/bonus-report`、`/commission-ledger`，及 `/v1/admin/*` 四個端點（`finance-report`、`bonus-performance-date`、`bonus-order-sequence`、`bonus-release-control`），另加排序正式確認三端點 |
| 起始 commit | 4e2ebbe9（main）；分支 `feat/bonus-missing-report-handlers` |
| 預計修改檔案 | 見第 8 節與 `MANIFEST.md`（新增 37 檔、修改 4 檔，另 `MANIFEST.md` 為 staging 說明、不推送；本目錄僅為 staging，本機暫存，未推送） |
| 是否部署 | 否 |
| 回復點 / tag | main 4e2ebbe9 |

## 2. 本次只允許改什麼

```text
- 移植 PR #345（不合併，分支 codex/bonus-attribution-20261114，HEAD f4a5b48b）的三個端點：
  bonus-performance-date、bonus-release-control、bonus-order-sequence（含 6 個支援模組與遷移 0087／0088／0089）。
- 依 main 前端改寫排序預覽：證據鍵改名為 contractValidAtOrderCreation、草稿接受可選 appendAfterConfirmed、
  預覽計算 canConfirm＋previewToken（SHA-256）＋previewExpiresAt（快照＋10 分鐘）＋confirmationReview＋confirmedServiceYear。
- 新增同一檔案內的正式確認 handler（confirm／confirm-status／confirm-cancel）：時鐘 CAS＋重試、requestKey 冪等、
  已取消拒絕再確認、同一批次已有確認回 batch_confirmed、取消已確認者回 alreadyConfirmed 且 safeToRetryNew:false；
  確認寫入 status='review_required' 的 bonus_transactions，不呼叫 /deals/confirm、不建對帳單、不付款。
- 新增共用 worker/bonus-reporting.mjs（performanceMonth 推導）、worker/bonus-report.mjs、worker/commission-ledger.mjs、
  worker/admin-finance-report.mjs、遷移 0107（確認事件表）。
- 掛載路由：worker/partner-bonus-v2.mjs 加 GET /bonus-report、/commission-ledger；worker-entry.mjs 在 journal handler 後
  掛載四個 /v1/admin/* handler（位置比照 PR #345，另加 confirm 與 finance-report）。
- 新增契約文件 docs/contracts/bonus-performance-date.md（修正 canConfirm 段落）、docs/contracts/bonus-reports.md；
  風險圖 docs/contracts/change-risk-map.json 新增 partner-bonus-reports 區域。
- 測試：移植 PR #345 的 3 個端點測試＋10 個 bonus-sequence-* 測試（改寫兩處），新增 confirm、bonus-report、
  commission-ledger、finance-report 測試；tools/run-smoke-contracts.js 的 fullChecks 註冊上述測試。
```

## 3. 本次禁止碰什麼

```text
- 不合併 PR #345；不移植其對共用 Worker 檔的四處修改：readPerformanceReportingDate＋confirmDeal 阻擋、
  partner-policy-11510.mjs 阻擋、partner-renewal-11511.mjs 月結不確定性檢查、partner-settlement-11510.mjs 候選 SQL 與阻擋。
- 不移植 partner-performance-reporting-date 與 partner-performance-settlement 測試。
- 不改獎金計算規則（calculatePartnerBonusV2、115.10／115.11 制度），不改三套計算系統並存狀態。
- 不動 schema（除新遷移 0087／0088／0089／0107）、bindings、排程、金鑰；不發真實 LINE 訊息、不動真實點數或交易。
- 不改前端模組（本步只對照 main 前端實作後端）。
```

## 4. 影響流程

- [ ] 我的名片
- [ ] AI名片夾
- [ ] 名片 OCR / 收錄名單
- [ ] 名片版本：標準 / 滿版 / 正方 / 影音
- [ ] LINE OA keyword
- [ ] LIFF route
- [ ] 分享 / 推播 / shareTargetPicker
- [ ] 點數 / 優惠券 / 發訊免費傳送
- [ ] 收件匣
- [ ] 跟進
- [ ] 公開池 / AI配對
- [x] 後台 CRM / 權限
- [x] 其他：獎金報表／傭金總帳／營運財務報表／業績歸屬日期／排序草稿與正式確認

## 5. 修改前必跑

```powershell
npm run guard:before
```

結果：

```text
PASS / FAIL：未執行——本機 staging 無 repo checkout 與執行環境，改由 PR 的 CI Contract Guard 驗證。
```

若 FAIL：停止，不修改程式，先修復既有破損或回報。

## 6. 必讀規格

按本次影響範圍勾選：

- [x] `docs/rules/core-invariants.md`
- [x] `docs/contracts/partner-bonus-v2.md`
- [x] `docs/contracts/bonus-performance-date.md`（本步新增，修正 canConfirm 段落）
- [x] `docs/contracts/bonus-reports.md`（本步新增，六端點＋確認流程＋已知限制）
- [x] `docs/contracts/change-risk-map.json`（新增 partner-bonus-reports 區域）
- [x] `docs/tests/regression-matrix.md`

## 7. 不變規則確認

- [x] 一個 UID 只能解析到自己的「我的名片」。（未觸及）
- [x] AI名片夾掃入名片不可變成本人名片。（未觸及）
- [x] 標準、滿版、正方、影音四種版本互不覆蓋。（未觸及）
- [x] `scannedBy`、推薦人、歸屬網不可被姓名或電話覆蓋。（未觸及）
- [x] 無推薦人時可 fallback 到 admin，但必須可標記。（未觸及）
- [x] 分享按鈕、傳送按鈕、網頁版按鈕各走自己的路徑。（未觸及）
- [x] 發訊與優惠券免費傳送，不扣發送者點數。（未觸及）
- [x] 消費折抵只使用手動輸入折抵點數。（未觸及）
- [x] 獎金計算規則不變；正式確認只建 `review_required` 獎金紀錄，不建對帳單、不付款、不呼叫 `/deals/confirm`。
- [x] 排序預覽不證明歷史完整（`completenessProven: false`）；日期登錄不自動計入正式結算（`affectsSettlement: false`）。

## 8. 實作紀錄

實際修改檔案：

```text
見 staging 目錄 ~/workspace/staging-bonus-handlers/MANIFEST.md（新增 37 檔、修改 4 檔）。
移植來源：PR #345 get_files 僅回 30 檔（工具截斷），以 get_diff 核對實為 40 檔；
支援模組實際路徑為 worker/bonus-sequence-*.mjs（扁平），非子目錄；支援測試實際為 10 個 bonus-sequence-*.test.mjs，非 9 個。
```

關鍵決策：

```text
- 以 main 前端為準改寫預覽：PR #345 說預覽始終 canConfirm: false，但 main 前端只在 canConfirm===true、
  previewToken 為 64 位 hex、previewExpiresAt 在 10 分鐘內時才顯示確認按鈕；故 handler 衍生 canConfirm，
  純計算函式 previewVerifiedSequence 仍恆回 canConfirm: false（純步驟不授權確認），兩者分工見契約文件。
- 證據鍵改名：contractCoversReportingPeriod → contractValidAtOrderCreation（main 前端檢查的鍵名）。
- 草稿 POST 接受第 9 個可選欄位 appendAfterConfirmed（布林值，預設 false），存入草稿並回傳於預覽；
  後端僅在既確認成交的業績區間確實早於本批最早一筆業績區間時免除阻擋（worker/bonus-sequence-scope.mjs）。
- 四處共用檔修改絕對不移植（見第 3 節）；performanceMonth 推導另寫在新模組 worker/bonus-reporting.mjs，
  不動 confirmDeal／結算行為。
- 正式確認的 10 分鐘效期由前端計時器依其收到的預覽執行；後端重算預覽並以 previewToken 綁定內容，
  伺服器端效期檢查僅為縱深防禦（見 bonus-reports.md L4）。
- legacySource: false：舊月結資料來源尚未建立，總帳與財務報表的舊月結數字皆為 0（前端已有提示）。
- 銀行資料來源待部署前核對：bank_* 欄位依 hand-sign 定義只在 partner 種申請書；
  本步以 full_applications 為主、partner_applications 備援，部署前須以一筆真實申請書核對實際存放位置（見 bonus-reports.md L2）。
- historicalRoster 為啟發式（有獎金流水但無契約紀錄），非名冊來源（見 bonus-reports.md L3）。
- 與結算的銜接（已確認獎金如何進入對帳）是第 5 步的問題，不在本步處理（見 bonus-reports.md L6）。
```

## 9. 修改後必跑

```powershell
npm run guard:after
```

結果：

```text
PASS / FAIL：未執行——本機 staging 無 repo checkout 與執行環境，改由 PR 的 CI Contract Guard 驗證。
另以本機 node --check 檢查全部新增／修改的 .mjs／.js 語法（通過）；完整測試須在 PR CI 執行。
```

## 10. 人工驗證

依需求填入實測項目：

| 測試項目 | 測試帳號 / UID | 結果 | 備註 |
| --- | --- | --- | --- |
| 合成測試：bonus-performance-date／release-control／order-sequence／confirm／report／ledger／finance | 合成 ADMIN（test fixture） | 待 PR CI | 皆為 node:test 合成資料，未用真實帳號 |
| 瀏覽器實測六端點對照前端模組 | 待補 | 待補 | 部署後以總管帳號逐一核對 |
| 正式環境驗證：銀行資料實際存放位置（L2） | 待補 | 待補 | 以一筆真實申請書核對 full／partner／reward_applications |

## 11. 上線判斷

- [ ] guard before 通過。
- [ ] guard after 通過。
- [ ] 修改範圍符合第 2 節。
- [ ] 沒有碰第 3 節禁止區域。
- [ ] 已確認是否需要部署 Worker / Pages。

結論：

```text
僅本機完成（staging，未推送、未開 PR）：待 guard 通過後再由維護者推送分支並開 PR。
```
