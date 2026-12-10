# 單次變更工作單：商盟馬車商路加音效

用途：每次修改功能前，先複製本模板到任務紀錄、PR 說明或 issue。
原則：先確認規格與風險，再改程式；改完後必跑 regression。

## 1. 變更摘要

| 項目 | 內容 |
| --- | --- |
| 日期 | 2026-12-10 |
| 需求來源 | 使用者要求：商盟拜訪店家，擲骰子還有馬車在跑的動作增加音效 |
| 目標功能 | 馬車商路擲骰、行進、到站播放 Web Audio 合成音效，不新增音檔 |
| 起始 commit | 165a8ed6e5826502ea21d5537411c0cc2a3db09b（main，含 PR #522 合併） |
| 預計修改檔案 | 見第 8 節 |
| 是否部署 | 否（前端改動隨 GitHub Pages 流程部署，本次只開 PR，不合併） |
| 回復點 / tag | 分支 codex/alliance-carriage-sound-effects-20261210 |

## 2. 本次只允許改什麼

```text
- 新增 js/modules/alliance-carriage-audio.mjs（Web Audio 合成音效引擎）。
- 在 js/modules/alliance-carriage-route.mjs 接入音效：advance() 擲骰播 dice、glide() 每換步幅播 trot、到站播 arrive、對話框關閉時 destroy。
- 在 js/modules/alliance-music.mjs 加一個 exported getter isAllianceSoundEnabled，共用現有配樂開關。
- js/modules/alliance-quest.js 只把 alliance-carriage-route.mjs?v=15 升為 ?v=16。
- docs/contracts/game-center.md 馬車商路加一條音效契約。
- 新增 test/alliance-carriage-audio.test.mjs（Node 單元測試，stub AudioContext），並在 tools/run-smoke-contracts.js fullChecks 登記。
```

## 3. 本次禁止碰什麼

```text
- 不改 Worker / wrangler / schema / cron / secrets。
- 不動 workerbackup.js、admin.html、admin-v2.html。
- 不刪任何檔案。
- 不改點數、走訪紀錄、店家資料、LINE 訊息流程。
- 不新增 UI 開關按鈕、不新增 localStorage 偏好。
- 不合併 PR（使用者尚未授權合併這次功能）。
```

## 4. 影響流程

- [x] 遊戲館：馬車商路（商盟）
- [ ] 我的名片
- [ ] AI名片夾
- [ ] 名片 OCR / 收錄名單
- [ ] 點數 / 優惠券 / 發訊免費傳送
- [ ] 後台 CRM / 權限
- [x] 其他：商盟背景配樂開關（唯讀共用，行為不變）

## 5. 修改前必跑

```powershell
npm run guard:before
```

結果：

```text
未在本機執行。本次任務規定不 clone、不在本機執行 repo 程式碼、不跑 npm/node，
改由 PR 上的 CI Contract Guard 驗證（見第 9 節）。
```

若 FAIL：停止，不修改程式，先修復既有破損或回報。

## 6. 必讀規格

按本次影響範圍勾選：

- [x] `AGENTS.md`（限定變更、work order、guard 流程）
- [x] `docs/contracts/change-risk-map.json`（scope lookup：無 alliance / carriage / audio 專屬區域，最接近為 store-cooperation-plans 與 game-center）
- [x] `docs/release/feature-change-protocol.md`（contract-first、guard:before / guard:after、work order）
- [x] `docs/contracts/game-center.md`（馬車商路章節：雙骰 1.1 秒、TROT_FRAMES=4、reduced-motion 行為）
- [x] `js/modules/business-island-audio.mjs`（Web Audio 合成參考實作：手勢解鎖、pendingEffect、離頁暫停）
- [x] `js/modules/alliance-music.mjs`（現有 enabled 開關接法）
- [x] `test/tank-audio.test.mjs`（stub AudioContext 單元測試先例）

## 7. 不變規則確認

- [x] 擲骰點數、行進步數、到站店家判定邏輯完全不變，音效只在既有事件點觸發。
- [x] AudioContext 不可用或被拒時全部 no-op，不影響擲骰與行進。
- [x] 不新增遠端檔案、不新增網路請求。
- [x] 不改走訪紀錄同步、不改店家載入、不改點數。

## 8. 實作紀錄

實際修改檔案：

```text
新增 js/modules/alliance-carriage-audio.mjs
修改 js/modules/alliance-carriage-route.mjs
修改 js/modules/alliance-music.mjs（新增 isAllianceSoundEnabled getter）
修改 js/modules/alliance-quest.js（?v=15 -> ?v=16，僅此一行）
修改 docs/contracts/game-center.md（馬車商路加音效契約一條）
新增 test/alliance-carriage-audio.test.mjs
修改 tools/run-smoke-contracts.js（fullChecks 登記新測試）
新增 docs/release/work-orders/2026-12-10-alliance-carriage-sound-effects.md（本單）
```

關鍵決策：

```text
- 音效引擎照 business-island-audio.mjs 的寫法：AudioContext 延遲建立、
  在「擲骰前進」點擊的手勢裡 resume/unlock；resume 尚未完成時，
  dice cue 以 pendingEffect 排隊，等 resume 完成再播，仍落在 1.1 秒擲骰動畫內。
- dice：6 個短促 triangle 音列（390Hz 起遞減）＋短噪聲，橫跨擲骰動畫。
- trot：每換一個步幅（cel 變化）播一次，低頻 sine 96→48Hz thud＋短噪聲，
  同一 currentTime 內最短間隔 0.09 秒去重。
- arrive：C 大調短琶音（C5/E5/G5 sine，間隔 0.07 秒）。
- 開關：共用 alliance-music 的 in-memory enabled（isAllianceSoundEnabled），
  關閉配樂時音效也不發聲；未新增 UI 按鈕與 localStorage 偏好。
- reduced-motion：不跑 glide 就不播 trot，dice 動畫跳過時不播 dice rattle，
  只保留到站短音。
- 停止條件：對話框關閉時 destroy（關閉 AudioContext、清掉未完成音效）、
  頁面隱藏時 suspend、glide 中斷時 isActive() 為 false 即停止排程。
- 快取版本：alliance-quest.js 的 alliance-carriage-route.mjs?v=15 -> ?v=16；
  新模組以 ?v=1 引入；alliance-music.mjs 保持 ?v=6（import specifier 不變，
  同一模組實例，共用 enabled 旗標）。
```

## 9. 修改後必跑

```powershell
npm run guard:after
```

結果：

```text
未在本機執行（同第 5 節原因）。改由 PR 上的 CI Contract Guard 驗證，
包含新測試 test/alliance-carriage-audio.test.mjs（已登記於 fullChecks）。
PR 開啟後每 3 分鐘查詢 check runs，最多 60 分鐘，回報 Guard 結果。
```

## 10. 人工驗證

依需求填入實測項目：

| 測試項目 | 測試帳號 / UID | 結果 | 備註 |
| --- | --- | --- | --- |
| 進商盟馬車商路，按「擲骰前進」聽到骰子滾動聲 | 待填 | 待填 | 手機瀏覽器第一次點擊才會解鎖聲音 |
| 馬車行進中聽到馬蹄聲，節奏跟步幅一致 | 待填 | 待填 |  |
| 到站聽到短琶音，店名與「進入店家」正常顯示 | 待填 | 待填 |  |
| 關閉配樂開關後，擲骰／行進／到站皆靜音 | 待填 | 待填 | 共用開關 |
| 開啟減少動態：無骰子／馬蹄聲，只有到站短音 | 待填 | 待填 |  |
| 關閉對話框後無殘留音效；切換分頁回來可繼續 | 待填 | 待填 |  |

## 11. 上線判斷

- [ ] guard before 通過。
- [ ] guard after 通過。
- [x] 修改範圍符合第 2 節。
- [x] 沒有碰第 3 節禁止區域。
- [x] 已確認是否需要部署 Worker / Pages。（不需：本次只開 PR，不合併、不部署）

結論：

```text
待 CI Contract Guard 結果：通過後由使用者決定是否合併。
```
