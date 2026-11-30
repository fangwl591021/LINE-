# 人脈島影音名片與參觀資格

- 2026-10-27 名冊追加[有效顯示姓名規則](member-discovery-name.md)：找會員、公開島名冊及參觀名冊排除空白／「未命名」佔位姓名，不以私人版本補公開名稱。補正後自動恢復，不刪歷史資料或更改註冊／審核資格。

- 使用者確認：9:16 人脈島影片；先走點數通加入流程，加入後可參觀但不能交流；完成註冊、本人名片 AI 審核通過才可交流。建議上傳本人名片，也保留自行填寫。
- 新增獨立 people-island-card.html 推廣／參觀入口，不覆蓋任何人的既有靜態或影音名片。影片展示實際場景、繁中字幕及配音；示意會員明確標示，不假冒真人訊息或在線。
- 新 API /v1/island-entry/status、/members：LINE access token 必須重新驗證；加入資格由 LINE friendship API 伺服器核對，不能信任 URL、前端旗標、任意 UID 或只是點過加入。
- status 回傳 stage：join（未加入）、register（無既有會員）、card（無有效本人名片）、review（待審／未通過）、ready（既有會員且有效本人名片 ai_review_status 明確 passed）。失敗保持未知並可重試，不當作通過。
- 參觀名冊只取原公開 self_profile 的安全摘要，不回傳電話、email、社群、網址、地址、私人名片、原始 UID、名片設定或聊天內容；保持停止聯絡、封鎖、canonical 身分條件。讀取不建立會員、不建聊、不送訊、不配對、不登記成已審核在線會員。
- 人脈島到場及公開發文、編輯內容、按讚仍檢查註冊會員和有效本人 self_profile 的明確 passed 審核。2026-11-30 起，會員私訊的開啟與送出只要求已註冊並有有效本人名片。空白、pending、failed 皆可使用私訊，收藏別人名片及 video_profile 不算本人資格。私訊保留原封鎖、參與者、歸屬和內容檢查。
- 名片審核通過不能由客戶端旗標授權：真正 AI 審核成功後，伺服器以已驗證操作者、名片識別及內容雜湊保存短期 KV 核對紀錄。儲存本人名片時須比對相符紀錄；既有已審核且內容未變者保持資格，變更審核內容但無相符紀錄則待審。AI／核對儲存失敗不提升資格，前端傳入 aiReviewStatus 或 safetyReview.pass 不能直接取得資格。
- 參觀 UI 只讀介紹，不能提供可繞過限制的聯絡按鈕、建立對話、發文或按讚。未完成資格時直接引導註冊／本人名片設定，保留 ref/network 歸因與返回入口；不自動公開本人名片。
- 既有會員資料、推薦歸屬、點數、LINE reply owner、排程、bindings、vars/secrets 不變；無 schema migration，不發正式測試訊息。

## 入口與平台規格

### 本人可編輯影片名片關鍵字（2026-10-26）

- 精準文字「人脈島」在原LINE簽章核對後、母站／GAS轉送前逐事件認領；回覆一則既有MEGA、9:16影片Flex，另附「編輯標題與說明」quick reply。群組只給私聊提示；standby、無token及同批重複token不回覆，不將已認領事件轉給其他reply owner。混合批次只重簽轉送剩餘事件，自然語句維持原路徑。
- 每位用戶只編輯自己的 `title / desc`，沿用原影片名片WYSIWYG畫布及文字欄位。固定影片、縮圖、加入及分享動作不開放修改，不因此開放全域個人影片上傳權限；原video_profile及三種靜態名片保持不變。
- 「編輯我的影音名片・標題與說明」在推廣頁可找到；quick reply 的 `islandVideoEdit=1` 只是開編輯器，沒有自動儲存或交流資格。原標題、說明可以取消；儲存錯誤或409保持草稿，切帳號／token／頁面時忽略舊結果並關閉編輯器。
- GET／PUT `/v1/island-video-card` 每次以LINE profile重新驗證登入，僅存本人設定。PUT白名單只有title、desc、revision、UUID requestKey；不能用URL或payload指定其他會員，標題1–80字、說明1–800字、拒絕控制字元。版本CAS防止兩分頁覆蓋，nonce與重試UUID分開。GET及關鍵字讀取不建立資料。
- additive migration0076只新增本人文案及儲存重試紀錄，不變動原個人名片、會員、角色、推薦來源或點數。canonical身分僅採LINE UID及明確有效old/new連結，不能把member row_id當成另一人UID；移轉兩端若各有文案，回409核對，不猜測覆寫。
- 分享仍取得fresh `/share-link`，現在並回傳當下分享者已儲存的title／desc／revision；不接收外來UID、ref或net來選文案。A分享給B後，B重新分享用B自己的連結及文案；不使用未儲存草稿或改寫最初推薦來源。
- 未加入或未註冊的已登入LINE用戶可編輯自己的宣傳文案，不會因此註冊會員、公開本人名片或通過交流審核。既有加入→只讀參觀→註冊及本人AI審核流程維持。


- people-island-card.html 為不需登入的影片預覽；所有實際加入／分享／參觀使用既有 LIFF index 入口 peopleIslandCard=1，保留 ref/net；不在可能超出 LIFF endpoint 範圍的獨立預覽頁初始化 LIFF。
- peopleIsland=1&islandSetup=register|card 只接既有註冊或本人名片設定；提供返回人脈島重新查核，審核通過後 peopleIsland=1 才開原完整島嶼。
- Flex 為獨立 mega 單泡泡、hero video 9:16、同比例封面與 altContent、純 URI 按鈕；不包 carousel，不覆寫會員 video_profile。分享只由使用者明確點擊並確認收件者，取消不顯示已傳送。
- LINE 官方規格核對： https://developers.line.biz/en/reference/line-login/#get-friendship-status 、https://developers.line.biz/en/docs/messaging-api/create-flex-message-including-video/ 、https://developers.line.biz/en/docs/liff/developing-liff-apps/ 、https://developers.line.biz/en/reference/liff/#share-target-picker 。

## 審核結果的伺服器權限

- 客戶端 aiReviewStatus 或 safetyReview.pass 不得提升資格。真實 reviewCardSafety 先核對登入與名片管理權限，再以實際 AI 結果寫入一小時 KV 憑據；綁定驗證會員、名片列及完整審核內容雜湊，包含模型輸入限制之外的文字／按鈕尾段。
- 最終合併後 self_profile 儲存只能採用相符憑據；舊的有效、未封存、未合併 self_profile 僅在審核內容未變時保留明確既有結果。其他來源的 passed 不得藉轉換來源繼承；改內容且無有效憑據回到 pending，不改私人／公開選擇。
- 新的通過報告無有效憑據時回傳 AI_REVIEW_RECEIPT_REQUIRED，不能讓前端誤報審核成功。KV／服務失敗不提升權限，未改內容的既有通過資格保留。參觀者或待審者不得寫入人脈島在線心跳。

## 分享好友及本人專屬連結

- 分享出的 Flex footer 保留加入按鈕，另增加「分享好友」URI；islandShare=1 僅代表使用者明確點擊後開啟選人視窗，不是加入或交流資格。普通入口不自動開啟，取消或失敗可手動重試，不因重新整理資格／BFCache／切帳號自動重開。
- GET /v1/island-entry/share-link 以即時 LINE profile 與 canonical 會員資料產生本人 ref/net 的固定 LIFF 入口，不接受外來 UID、ref、net 或網址；只回傳本人的入口。未加入也可分享宣傳卡，原參觀好友及交流審核資格維持。
- 每次分享 A→B→C 使用當下分享者自己的連結。收到別人的連結時，於已驗證的本人瀏覽器身分下保存原首次推薦來源，沿用既有 writeFirstReferral／resolveReferralForRegistration；分享不改寫任何已存在會員關係。
- 不接管母站「會員分享」關鍵字或 replyToken，不增加 LINE 推播、獎勵或正式資料寫入。專屬連結取得失敗或登入變更時不分享錯誤連結。

## 上傳名片／用 LINE 生成

- card/review 的「查看名片與審核」拆成固定左右兩欄：左上傳名片，右用 LINE 生成並標示需填個資；分享仍可操作。手機不能自動變成上下堆疊。
- 兩種方式均使用已登入者本人的名片；若尚未註冊，先走原註冊並保留選擇、ref/net及返回入口。upload 接既有本人名片的新建 OCR 或原圖片更新，不能變成收藏他人名片。
- LINE 生成先展示既有個資表單，必填姓名與手機，遵守既有生日格式及隱私同意；明確確認儲存成功後才繼續。不能在網址載入或表單驗證／儲存失敗時生成。
- 生成前再次確認有效本人靜態名片；已有名片只開既有編輯，不重複生成或覆寫；讀取失敗不能當不存在。避免重複點擊，異動途中登入變更即停止。沿用 private/pending 狀態及原 AI 審核，不自動公開或放行交流。
