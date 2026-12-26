# 交流貼文可見性契約

- 預設列表與詳情只回傳 published，hidden 不出現在前台，不能透過直接 handle 繞過。
- ownOnly=true 為私人管理查詢，必須有伺服器已驗證 actor.userId；只查該作者的 published / hidden，忽略 payload 中的 UID。不得恢復或查出 draft / archived。
- 隱藏與重新顯示沿用 updateExchangeZonePost，hidden 必須是布林值。單一條件 UPDATE 同時限制作者、handle、原狀態；重送相同目標狀態為冪等操作。
- 不變更 body / card_row_id / published_at / expires_at / point_cost / publish_operation_id，不扣點或退款，不改名片本身的公開設定。
- 作者透過「我的貼文」查看隱藏狀態、重新顯示或刪除。隱藏中的編輯按鈕停用，須先重新顯示。
- 隱藏後既有優惠券傳送／核銷、按讚及交流聯絡仍受 published 條件限制。優惠券自己的期限及每會員限核銷一次規則不變。
- 網路或資料庫錯誤不得先呈現成功；前端切換公／私清單必須忽略過期回應，避免私有內容出現在公開頁籤。
- 測試：test/exchange-zone-visibility.test.mjs，加入完整 change guard。

## 動態牆媒體

- 公開動態更名為動態牆；文案讀取沿用相同 published／本人管理條件，`wall: true` 的列表回傳完整文案。既有摘要 API 仍相容。
- 每則貼文可附最多 4 張 JPG／PNG／WebP／GIF（每張 8 MB）、1 部 MP4（40 MB）。上傳必須經 LINE 驗證、交流開放及本人名片已通過 AI 審核。R2 檔案驗證格式及大小；儲存前核對 R2 歸屬證明。不得任意附他人媒體。
- 0110 新增 media_json 欄位；既有貼文預設無媒體，舊編輯請求若省略 media 保留原媒體，明確空陣列清除。隱藏及刪除不變動附件與優惠券，清單／詳情遵守既有可見性。媒體採既有 R2 公開網址，隱藏時不再從公開貼文 API 提供網址。
- 媒體檔案上傳及確認在刊登點數作業前完成；既有文案 AI 審核、扣點、冪等、退款及優惠券核銷維持不變。AI 文案審核不代表影音內容已經辨識審核。
