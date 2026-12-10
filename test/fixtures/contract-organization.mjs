import {readFileSync} from 'node:fs';
import {handSignFixture} from './hand-sign-applications.mjs';
export {ADMIN,REWARD,OTHER} from './hand-sign-applications.mjs';

export async function organizationFixture(t) {
 const f=await handSignFixture(t);
 f.sql.exec(readFileSync(new URL('../../migrations/0083_partner_org_roster.sql',import.meta.url),'utf8'));
 f.sql.exec(`ALTER TABLE users ADD COLUMN crm_project_independent_at TEXT;
  CREATE TABLE partner_contract_enrollments(member_uid,sponsor_uid);
  CREATE TABLE partner_bonus_deal_confirmations(buyer_uid,recruiter_uid,order_id,deal_type,confirmed_at);
  CREATE TABLE partner_bonus_order_snapshots(order_id,recruiter_uid);
  CREATE TABLE partner_attribution_events(id,target_uid,manager_uid,effective_at,verified_at);
  CREATE TABLE member_chat_blocks(member_id,blocked_id);
  CREATE TABLE orders(order_id,buyer_id,order_type,payment_status,gross_amount,recruiter_id,placement_parent_id,placement_side,paid_at,created_at);`);
 return f;
}
