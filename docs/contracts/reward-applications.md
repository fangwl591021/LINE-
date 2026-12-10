# Reward unit applications

- Four explicitly chosen documents use the signing lifecycle: reward-unit, discount-store, partner 115.10 and full-plan. Signing the free reward/discount document never implies accepting a partner or paid full-plan agreement.
- Fresh LINE authentication is required. Only the submitting LINE UID or existing verified admin can read a record. Admin review rechecks stored authority in the write.
- Pre-sign preview freezes validated fields and server terms for 30 minutes. Submission requires electronic, terms and authority confirmations plus bounded signature strokes. A changed preview invalidates the old unsigned one.
- Preview ID is the idempotency key. Exact retries return the same record; differing submissions are rejected. Signed records cannot be edited. New content requires new signature.
- Private D1 stores full terms, fields, signer UID, strokes, server time and checksum. Never store tokens or signatures in logs, public R2, KV or URLs. Hash is not CA certification.
- Review accepts or rejects once; concurrent review cannot overwrite. Review never grants roles, awards points or publishes the unit.
- UI has visible close/back, account/lifecycle guards and stable retry payloads. PDF is a client-rendered copy of the immutable server snapshot, not a client-uploaded authoritative document.
- Tests: auth/ownership/admin denial, expiry, idempotency, invalid input/strokes, review concurrency, mobile signing and full PDF rendering.
- Reward applications include optional editable 「推薦人姓名／推薦人會員編號」 as `performance_owner_name` / `performance_owner_member_number`: fill both or neither, number must be 11–20 digits. They are independently declared for this cooperation and frozen with their labels in preview/signing/PDF; CRM joining referral stays unchanged. Historical signed snapshots and retries are preserved.
- Member settings offer a visible 「合作申請」 button beside the registration section. The homepage member avatar opens that section with the button in view; it opens the same four-kind personal signing UI as the mall, with the current page, LINE token and user snapshot guarding asynchronous loading and dialog lifetime. Existing authentication and registered-member checks still apply.

## Discount-store application (2026-10-23)

- `/v1/discount-applications` reuses the signing lifecycle but only maps three fixed SQL identifiers to independent discount tables. Reward previews, records, terms and consent remain isolated and readable.
- Full terms are from the supplied discount-store application: free application, minimum 10%, ordinary 10%-50% range, special events independently set, publication permission, merchant responsibility and termination contact. This does not set any actual cashier/catalog percentage.
- Fields: store/unit name, main products/services, business types including other, applicant, mobile, optional LINE ID and declared assisting partner. Canonical CRM referrer remains separately server-snapshotted; declared partner is not verified identity or referral reassignment.
- Require all five explicit confirmations: electronic signing, terms, representative authority, discount agreement and public-information permission. Neither signed record nor signature is published; publication and enabling permissions remain separate.
- Admin review cannot write roles, balances, referral links, products, cashier or public listings. All old reward tests must still pass.

## Partner 115.10 and full-plan signing (2026-10-28)

- Fixed `/v1/partner-applications` and `/v1/full-applications` use separate preview, signed-record and review tables. Current source/version pins and private template checksums are validated before preview and again by the atomic signed INSERT; revoked/changed previews cannot sign, existing signed records remain readable.
- Original private DOCX files and full terms (including bank information) are not published with Pages. Only source hashes and field definitions are in code. Private D1 `signing_application_templates` serves the approved full terms and policy clarifications after fresh login; source JSON/SQL/PDF QA artifacts stay outside the public repository.
- The 2026-10-29 partner source SHA256 is `1fa48f76ed888e656a5e1efac84c670b1132f8f1cf6a62fa8c8c76b48ba7f42c`; the previous partner source SHA256 is `224dac420aba1f0990f5de713e7125c4d9699a6a11f84ee6aed6f8ddee7da4aa`; full-plan source is `27fcbe65095b3a5fd06e2ec51b312d44b5e8ae5f60a241a880d1e03613cf1821`. The new partner source has 103 paragraphs; approved clarifications remain part of each signed snapshot and PDF copy. Existing signed snapshots retain their original source and terms.
- The amended 115.10 document changes the company's payment information and removes a blank representative field; the user directed that the separate legal-entity representative field remain required in the signing form. Articles 1–13 are unchanged and no commission calculation or prior record is rewritten. The Worker accepts only the two pinned partner source/version/title combinations during the private D1 template cutover; unfinished old previews must be recreated after the switch.
- The prior user decisions are visibly included: Article12 prevails over conflicting Article10, established unpaid awards cancel on termination with paid ledgers preserved; quota is the most recent rolling12months with renewals/reactivation excluded. No other policy calculation changes.
- Partner forms include party/representative, contact, bank and editable `performance_owner_name` / `performance_owner_member_number` fields, displayed as 「推薦人姓名」 / 「推薦人會員編號」 per the 2026-10-30 naming clarification. Existing signed field labels remain immutable. Applicants enter the actual performance attribution independently of joining/CRM referral; fill both or leave both blank. Member number is 11–20 digits. The signed snapshot and PDF preserve this declaration for administrator review; no CRM reassignment or bonus write occurs. New partner previews carry `attribution_mode=applicant_performance_v1`; legacy unsigned previews require a fresh preview, while old signed records and exact retries remain unchanged. CRM referral is retained separately as historical context and does not supply or gate the new attribution. Full-plan fields and referral guards are unchanged; annual6000ex-tax/6300inclusive, submit does not charge.
- CRM「組織位置」顯示「共創簽署推薦」與審核狀態。此欄沿用簽署快照的姓名與會員編號。多份簽署所填的推薦編號有衝突時提示核對。已駁回申請不列入。
- All types remain pending review; signing/review never assigns roles, enrolls a partner bonus contract, creates a paid order, or changes points. Existing partner registry remains an explicit admin verification step using the signed document.
- Review rechecks all seven stored authority fields including name/phone because existing hard-admin authority may use them. The same atomic INSERT also preserves the original resolver's unique cross-row aliases and exact active-link set, so an identity conflict introduced after authorization cannot review. No client URL or UI role grants access.

## Submission notifications

- Additive0078 attaches AFTER INSERT outbox triggers to all four signed tables. No historical backfill; successful retry cannot enqueue twice. No signature, bank or full document appears in notification payloads/logs.
- Existing minute cron processes one recipient cohort per invocation with a30-second collection delay. Typically1–3minutes; backlog, revoked authority, LINE failure or quota can delay it. Up to10 documents for the same current administrator use one push; two or more use a Flex carousel.
- Existing admin IDs/name clues only discover candidates; the original admin-page identity resolver and role mapper decide authority again immediately before delivery. Conflicting identities cancel ordinary admin delivery without rerouting. A separately, explicitly designated exact LINE UID may receive a minimal notification even if its member identities conflict; the recipient sees the same signer name as other recipients and still needs separate authority to read the contract. The designated UID is checked exactly and is not a public recipient setting.
- Each bubble shows the applicant_name recorded on that signed application, matched by document kind and ID. A missing name directs the recipient to the application. Names are confined to the bubble body and omitted from the notification preview and links.
- A frozen recipient/payload and stable LINE retry UUID are private and persistent. Timeout/unknown responses use the same key, bounded attempts and less than24hours; accepted409 responses finalize without duplicate push. Permanent failure does not delete a signed record or grant a new signing request.
- Deep link carries only fixed kind and opaque application ID. Fresh LINE/admin validation is required to open the specific review; a nonadmin link holder cannot read the contract.
- No new cron schedule, bindings/secrets or message-reply owner; no real test submissions or pushes. Notification events begin only with future real successful submissions.

## List navigation stability
- During category/refresh/pagination reads, retain four category buttons and current selected kind; update only results. Keep the list dialog anchored, including empty/error states. Failed reads retain refresh and category navigation; account changes invalidate the dialog. CRM target UID remains attached to each category request.

## 雙向完整版申請 Email

- 會員註冊及資料維護可選填 Email。僅本人經當次 LINE 驗證後可讀寫，使用專用聯絡資料表。Email 不寫入簽署快照、公開名片、前端會員快取或推播內容。
- 新簽署及其實際審核結果在原資料寫入時排入通知，每份申請、每類事件最多一次。未設定發信時保留待寄；寄出前重讀本人與信箱，信箱變更或身分失效會取消舊待寄。發信結果不明時以待查狀態保留，由服務紀錄確認後處理。
- 寄件需要有權寄送給一般申請人信箱的 Cloudflare Email Sending、`FULL_APPLICATION_EMAIL` 綁定及 `FULL_APPLICATION_EMAIL_FROM`。寄件地址採 `no-reply@notify.smartmenu.tw`。通知信只含狀態與本人驗證連結。用提交申請的 LINE 帳號開啟後，手機可直接閱讀完整簽署紀錄。

## Explicit CRM plan action (2026-11-06)
- The targeted CRM application dialog exposes a separate member plan selector/save action to authorized CRM administrators. It delegates to the existing CRM updateUserRole handler and role API; store is labeled 雙向完整版. Reward/redeem/user preserve their capabilities. Protected/noneditable accounts and untargeted/member signing dialogs do not offer this action.
- Category navigation, signature submission and review still never change roles. Only explicit plan save may change the selected member role. Show success only after the existing handler updates the saved CRM state; failures/cancel retain the prior saved state. Reopening reads CRM state, not last selected application kind. Payments, qualification evidence, contract enrollment, settlement and signed snapshots stay separate.
