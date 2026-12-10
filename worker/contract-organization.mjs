import {ShopError} from './store-shop.mjs';

const MAX_NODES = 240;
const ORGANIZATION_VIEWER_NUMBER = '20260514001';
const CURRENT_NUMBERED_MEMBER = `
  length(u.line_id)=33 AND substr(u.line_id,1,1)='U' AND lower(substr(u.line_id,2)) NOT GLOB '*[^0-9a-f]*'
  AND length(u.member_number)>=11 AND u.member_number NOT GLOB '*[^0-9]*'
  AND NOT EXISTS(SELECT 1 FROM user_identity_links l WHERE l.status='active' AND l.old_line_id=u.line_id)`;

async function membersByNumber(db, number) {
  const {results} = await db.prepare(`SELECT u.line_id FROM users u
    WHERE u.member_number=? AND ${CURRENT_NUMBERED_MEMBER} LIMIT 2`).bind(number).all();
  return results;
}

export async function canBrowseContractOrganizations(viewer) {
  const members = await membersByNumber(viewer.db, ORGANIZATION_VIEWER_NUMBER);
  return members.length === 1 && members[0].line_id === viewer.uid;
}

export async function contractOrganizationTarget(db, number) {
  const members = await membersByNumber(db, number);
  if (members.length > 1) throw new ShopError('這個會員編號對應多個帳號，請聯絡管理員',409);
  if (!members.length) throw new ShopError('查不到這位會員',404);
  return members[0].line_id;
}

export async function searchContractOrganizationMembers(db, query) {
  const {results} = await db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(u.name),''),'會員') AS name,u.member_number AS memberNumber
    FROM users u WHERE (u.member_number=?1 OR instr(lower(u.name),lower(?1))>0)
      AND ${CURRENT_NUMBERED_MEMBER}
    ORDER BY (u.member_number=?1) DESC,(lower(u.name)=lower(?1)) DESC,u.name,u.member_number
    LIMIT 12`).bind(query).all();
  return results;
}

export async function readOrganizationPayments(db, memberId, memberIds, includeDirect) {
  const {results} = await db.prepare(`
    WITH RECURSIVE
    displayed(uid) AS (SELECT value FROM json_each(?1)),
    inviter_ids(uid) AS (
      SELECT r.line_id FROM users r WHERE ?3=1 AND r.line_id<>'' AND ?2 IN (r.line_id,r.row_id)
      UNION
      SELECT l.old_line_id FROM inviter_ids i JOIN user_identity_links l ON l.new_line_id=i.uid AND l.status='active'
    ),
    inviter_keys(id) AS (
      SELECT uid FROM inviter_ids
      UNION SELECT u.row_id FROM users u JOIN inviter_ids i ON i.uid=u.line_id
    ),
    direct(uid) AS (
      SELECT u.line_id FROM users u JOIN users r ON ?2 IN (r.line_id,r.row_id)
      WHERE u.referrer_id IN (SELECT id FROM inviter_keys) AND u.line_id NOT IN (SELECT uid FROM inviter_ids)
        AND ${CURRENT_NUMBERED_MEMBER}
        AND NOT EXISTS(SELECT 1 FROM member_chat_blocks b WHERE
          (b.member_id=r.row_id AND b.blocked_id=u.row_id) OR (b.member_id=u.row_id AND b.blocked_id=r.row_id))
    ),
    candidates(uid) AS (SELECT uid FROM displayed UNION SELECT uid FROM direct),
    identity(uid,line_id) AS (
      SELECT c.uid,u.line_id FROM candidates c JOIN users u ON c.uid IN (u.line_id,u.row_id)
        WHERE u.line_id<>'' AND (SELECT count(*) FROM users m WHERE c.uid IN (m.line_id,m.row_id))=1
      UNION
      SELECT i.uid,CASE WHEN l.old_line_id=i.line_id THEN l.new_line_id ELSE l.old_line_id END
      FROM identity i JOIN user_identity_links l ON l.status='active' AND i.line_id IN (l.old_line_id,l.new_line_id)
    ),
    canonical(uid,member_key) AS (
      SELECT i.uid,COALESCE(max(CASE WHEN NOT EXISTS(SELECT 1 FROM user_identity_links l
        WHERE l.status='active' AND l.old_line_id=i.line_id) THEN i.line_id END),min(i.line_id))
      FROM identity i GROUP BY i.uid
    ),
    buyer_keys(uid,buyer_id) AS (
      SELECT uid,line_id FROM identity
      UNION SELECT i.uid,u.row_id FROM identity i JOIN users u ON u.line_id=i.line_id
    ),
    fees(uid,member_key,status) AS (
      SELECT c.uid,c.member_key,
        CASE WHEN max(o.payment_status='paid' AND o.gross_amount>0)=1 THEN 'paid'
          WHEN max(o.payment_status='project_waived')=1 THEN 'waived' ELSE 'unpaid' END
      FROM canonical c JOIN buyer_keys b ON b.uid=c.uid LEFT JOIN orders o ON o.buyer_id=b.buyer_id
        AND o.order_type IN ('tenant_annual_fee','tenant_renewal_fee') AND o.payment_status IN ('paid','project_waived')
      GROUP BY c.uid,c.member_key
    )
    SELECT f.uid,f.member_key,f.status,0 AS total FROM fees f JOIN displayed d ON d.uid=f.uid
    UNION ALL
    SELECT NULL,NULL,f.status,count(DISTINCT f.member_key) FROM fees f JOIN direct d ON d.uid=f.uid
    WHERE NOT EXISTS(SELECT 1 FROM canonical c JOIN displayed g ON g.uid=c.uid WHERE c.member_key=f.member_key)
    GROUP BY f.status
  `).bind(JSON.stringify([...new Set(memberIds)]),memberId,Number(includeDirect)).all();
  const paymentCounts={paid:0,unpaid:0,waived:0,unknown:0,directOnly:{paid:0,unpaid:0,waived:0}};
  const feesById=new Map();
  for (const row of results) {
    if (row.uid) feesById.set(row.uid,row);
    else paymentCounts.directOnly[row.status]=Number(row.total);
  }
  const seenMembers=new Set([feesById.get(memberId)?.member_key||memberId]);
  const statusById=new Map();
  for (const member of memberIds) {
    const fee=feesById.get(member);
    const status=fee?.status||'unknown';
    statusById.set(member,status);
    const memberKey=fee?.member_key||member;
    if (seenMembers.has(memberKey)) continue;
    seenMembers.add(memberKey);
    paymentCounts[status]++;
  }
  return {paymentCounts,statusById};
}

// Only the authenticated route can grant cross-chart access. Supplemental
// referrals can extend a branch for that viewer, but never establish a deal.
export async function contractOrganization(db, memberId, depth, view='referral', canBrowse=false) {
  const rows = (await db.prepare(`
    WITH RECURSIVE
    claims(child, parent) AS (
      SELECT a.owner_uid, COALESCE((
        SELECT CASE WHEN count(DISTINCT r.parent_key)=1 THEN min(r.parent_key) END
        FROM partner_org_roster r JOIN partner_bonus_deal_confirmations d
          ON d.buyer_uid=r.node_key AND d.recruiter_uid=r.parent_key AND d.deal_type='manual_roster_receipt'
        JOIN orders o ON o.order_id=d.order_id AND o.order_type='tenant_annual_fee' AND o.payment_status='paid'
        WHERE r.node_key=a.owner_uid AND instr(r.source_ref,'；名冊推薦帳號已核對：'||p.member_number||'；')>0
      ), p.line_id) FROM partner_applications a
        JOIN partner_application_reviews v ON v.application_id=a.id AND v.decision='accepted'
        JOIN users p ON p.member_number=NULLIF(json_extract(a.snapshot_json,'$.fields.performance_owner_member_number'),'')
        WHERE json_extract(a.snapshot_json,'$.attribution_mode')='applicant_performance_v1'
      UNION
      SELECT member_uid, sponsor_uid FROM partner_contract_enrollments WHERE sponsor_uid!=''
    ),
    edges(child,parent) AS (
      SELECT child,MIN(parent) FROM claims GROUP BY child
        HAVING COUNT(DISTINCT parent)=1 AND child!=MIN(parent)
    ),
    roster AS (SELECT * FROM partner_org_roster WHERE root_uid=?1),
    -- Only consider active, unambiguous members when crossing chart boundaries.
    numbered(uid) AS (
      SELECT u.line_id FROM users u
      WHERE ?5=1 AND ${CURRENT_NUMBERED_MEMBER}
        AND u.member_number IN (SELECT member_number FROM users GROUP BY member_number HAVING count(*)=1)
    ),
    confirmed_roster(child,parent) AS (
      SELECT DISTINCT r.node_key,r.parent_key FROM partner_org_roster r
      JOIN numbered child ON child.uid=r.node_key JOIN numbered parent ON parent.uid=r.parent_key
      WHERE (r.root_uid=?1 OR r.root_uid=r.parent_key)
        AND instr(r.source_ref,'；名冊推薦關係已確認：')>0
        AND NOT EXISTS(SELECT 1 FROM claims c WHERE c.child=r.node_key)
        AND NOT EXISTS(SELECT 1 FROM partner_org_roster x WHERE x.node_key=r.node_key
          AND x.parent_key NOT IN ('','@upline',r.parent_key) AND instr(x.source_ref,'；名冊推薦關係已確認：')>0)
    ),
    paid_applications AS (
      SELECT u.line_id AS child,p.line_id AS parent FROM users p JOIN users u ON u.referrer_id=p.line_id
      WHERE (p.line_id=?1 OR (?5=1 AND u.line_id IN (SELECT owner_uid FROM full_applications)
          AND p.line_id IN (SELECT uid FROM numbered) AND u.line_id IN (SELECT uid FROM numbered)
          AND NOT EXISTS(SELECT 1 FROM partner_org_roster x WHERE x.node_key=u.line_id
            AND (x.root_uid=p.line_id OR (x.parent_key NOT IN ('','@upline') AND instr(x.source_ref,'；名冊推薦關係已確認：')>0)))))
        AND u.line_id<>p.line_id AND p.member_number<>'' AND ${CURRENT_NUMBERED_MEMBER}
        AND (SELECT count(*) FROM users WHERE member_number=p.member_number)=1
        AND NOT EXISTS(SELECT 1 FROM claims c WHERE c.child=u.line_id)
        AND NOT EXISTS(SELECT 1 FROM roster r WHERE r.node_key=u.line_id)
        AND (SELECT count(DISTINCT trim(json_extract(a.snapshot_json,'$.fields.assisted_partner')))
          FROM full_applications a JOIN full_application_reviews v ON v.application_id=a.id AND v.decision='accepted'
          WHERE a.owner_uid=u.line_id AND json_extract(a.snapshot_json,'$.form_kind')='full'
            AND NULLIF(trim(json_extract(a.snapshot_json,'$.fields.assisted_partner')),'') IS NOT NULL
          HAVING min(trim(json_extract(a.snapshot_json,'$.fields.assisted_partner')))=p.member_number)=1
        AND EXISTS(SELECT 1 FROM orders o WHERE o.buyer_id IN (u.line_id,u.row_id)
          AND o.order_type='tenant_annual_fee' AND o.payment_status='paid' AND o.gross_amount>0 AND o.recruiter_id=p.line_id)
        AND NOT EXISTS(SELECT 1 FROM orders o LEFT JOIN partner_bonus_deal_confirmations d ON d.order_id=o.order_id
          WHERE o.buyer_id IN (u.line_id,u.row_id) AND o.order_type='tenant_annual_fee' AND o.payment_status='paid'
            AND (o.recruiter_id NOT IN ('',p.line_id) OR d.recruiter_uid<>p.line_id))
    ),
    order_placement AS (
      SELECT u.line_id AS child,p.line_id AS parent,o.placement_side AS side,o.order_type,
        date(COALESCE(NULLIF(o.paid_at,''),o.created_at),'+8 hours') AS paid_day,
        row_number() OVER(PARTITION BY u.line_id ORDER BY
          datetime(COALESCE(NULLIF(o.paid_at,''),o.created_at)) DESC,o.order_id DESC) AS seq
      FROM orders o JOIN users u ON o.buyer_id IN (u.line_id,u.row_id)
      JOIN users p ON o.placement_parent_id IN (p.line_id,p.row_id)
      WHERE o.payment_status='paid' AND o.order_type IN ('tenant_annual_fee','tenant_renewal_fee')
        AND o.placement_parent_id<>'' AND u.line_id<>'' AND p.line_id<>'' AND u.line_id<>p.line_id
        AND (SELECT count(*) FROM users b WHERE o.buyer_id IN (b.line_id,b.row_id))=1
        AND (SELECT count(*) FROM users b WHERE o.placement_parent_id IN (b.line_id,b.row_id))=1
        AND NOT EXISTS(SELECT 1 FROM user_identity_links l WHERE l.status='active' AND l.old_line_id IN (u.line_id,p.line_id))
    ),
    -- Only a confirmed independence record with a matching referral edge can
    -- pass a pair up. Project exemptions and invitation links do not qualify.
    independent AS (
      SELECT e.child AS sponsor,e.parent AS destination,
        min(date(substr(r.source_ref,instr(r.source_ref,'；名冊獨立已確認：')+length('；名冊獨立已確認：'),10))) AS confirmed_day
      FROM edges e JOIN partner_org_roster r ON r.node_key=e.child
      JOIN users s ON s.line_id=e.child JOIN users p ON p.line_id=e.parent
      WHERE instr(r.source_ref,'；名冊獨立已確認：')>0 AND coalesce(s.crm_project_independent_at,'')=''
        AND NOT EXISTS(SELECT 1 FROM user_identity_links l WHERE l.status='active' AND l.old_line_id IN (s.line_id,p.line_id))
      GROUP BY e.child,e.parent
      HAVING count(DISTINCT r.parent_key)=1 AND min(r.parent_key)=e.parent
    ),
    first_fees AS (
      SELECT e.child,i.sponsor,i.destination,i.confirmed_day,
        min(datetime(coalesce(nullif(o.paid_at,''),o.created_at))) AS first_paid
      FROM independent i JOIN edges e ON e.parent=i.sponsor AND e.child<>i.destination
      JOIN users u ON u.line_id=e.child
      JOIN orders o ON o.buyer_id IN (u.line_id,u.row_id)
      WHERE o.order_type='tenant_annual_fee' AND o.payment_status='paid' AND o.gross_amount>0
        AND (SELECT count(*) FROM users m WHERE o.buyer_id IN (m.line_id,m.row_id))=1
        AND NOT EXISTS(SELECT 1 FROM user_identity_links l WHERE l.status='active' AND l.old_line_id=e.child)
      GROUP BY e.child,i.sponsor,i.destination,i.confirmed_day
    ),
    qualifying AS (
      SELECT f.*,row_number() OVER(PARTITION BY sponsor ORDER BY first_paid,child) AS position,
        count(*) OVER(PARTITION BY sponsor) AS total
      FROM first_fees f WHERE date(first_paid,'+8 hours')<=confirmed_day
    ),
    transfers AS (
      SELECT q.child,q.sponsor,q.destination FROM qualifying q
      LEFT JOIN order_placement p ON p.child=q.child AND p.seq=1
      WHERE q.total>=2 AND q.position<=2
        AND (p.child IS NULL OR p.parent=q.destination OR
          (p.parent=q.sponsor AND p.order_type='tenant_annual_fee' AND p.paid_day<=q.confirmed_day))
        AND NOT EXISTS(SELECT 1 FROM partner_bonus_deal_confirmations d
          JOIN orders o ON o.order_id=d.order_id
          LEFT JOIN partner_bonus_order_snapshots s ON s.order_id=d.order_id
          WHERE d.buyer_uid=q.child AND o.order_type='tenant_annual_fee' AND o.payment_status='paid'
            AND coalesce(nullif(s.recruiter_uid,''),d.recruiter_uid)<>q.sponsor)
    ),
    placement(child,parent) AS (
      SELECT p.child,p.parent FROM order_placement p WHERE p.seq=1
        AND NOT EXISTS(SELECT 1 FROM transfers t WHERE t.child=p.child)
      UNION ALL
      SELECT child,destination FROM transfers
    ),
    visible(child,parent,verified,listed,supplement_confirmed) AS (
      SELECT e.child,e.parent,1,EXISTS(SELECT 1 FROM roster r WHERE r.node_key=e.child AND r.parent_key=e.parent),0 FROM edges e WHERE ?4='referral'
      UNION ALL
      SELECT r.node_key,r.parent_key,0,1,
        instr(r.source_ref,'；名冊推薦關係已確認：')>0 AND EXISTS(
          SELECT 1 FROM confirmed_roster c WHERE c.child=r.node_key AND c.parent=r.parent_key)
      FROM roster r
        WHERE ?4='referral' AND r.parent_key NOT IN ('','@upline') AND NOT EXISTS(SELECT 1 FROM claims c WHERE c.child=r.node_key)
      UNION ALL
      SELECT c.child,c.parent,0,0,1 FROM confirmed_roster c
        WHERE NOT EXISTS(SELECT 1 FROM roster r WHERE r.node_key=c.child)
          AND NOT EXISTS(SELECT 1 FROM paid_applications a WHERE a.child=c.child)
      UNION ALL
      SELECT a.child,a.parent,0,0,1 FROM paid_applications a WHERE ?4='referral'
      UNION ALL
      SELECT p.child,p.parent,1,0,0 FROM placement p WHERE ?4='placement'
    ),
    branch(uid,parent,level,path,verified,scoped,supplement_confirmed) AS (
      SELECT line_id,NULL,0,'|'||line_id||'|',1,0,0 FROM users WHERE line_id=?1
      UNION ALL
      SELECT e.child,e.parent,b.level+1,b.path||e.child||'|',e.verified,
        (b.scoped OR NOT (e.verified OR (?5=1 AND e.supplement_confirmed))),e.supplement_confirmed
        FROM branch b JOIN visible e ON e.parent=b.uid AND (NOT b.scoped OR e.listed)
        WHERE b.level<?2 AND instr(b.path,'|'||e.child||'|')=0
      ORDER BY 3,1 LIMIT ?3
    )
    SELECT b.uid,b.parent,b.level,b.verified,
      (b.supplement_confirmed OR (u.line_id IS NOT NULL AND r.parent_key=b.parent AND instr(r.source_ref,'；名冊推薦關係已確認：')>0)) AS roster_confirmed,
      CASE WHEN b.level=0 THEN (SELECT CASE WHEN count(*)=1 THEN max(coalesce(p.name,r.alias)) END
        FROM roster r LEFT JOIN users p ON p.line_id=r.node_key
        WHERE r.parent_key='@upline' AND (SELECT count(*) FROM roster WHERE parent_key='@upline')=1 AND NOT EXISTS(SELECT 1 FROM claims c WHERE c.child=b.uid AND c.parent<>r.node_key)) END AS reported_upline,
      COALESCE(u.name,r.alias) AS name,u.member_number,u.crm_project_independent_at,
      (SELECT p.side FROM order_placement p WHERE ?4='placement' AND p.child=b.uid AND p.parent=b.parent AND p.seq=1) AS placement_side,
      (SELECT coalesce(p.name,'') FROM transfers t JOIN users p ON p.line_id=t.destination WHERE t.child=b.uid) AS transfer_parent,
      (SELECT count(*) FROM transfers t WHERE t.sponsor=b.uid) AS transferred_count,
      (SELECT ref.name FROM users ref WHERE ref.line_id=COALESCE(
        (SELECT COALESCE(NULLIF(s.recruiter_uid,''),d.recruiter_uid) FROM partner_bonus_deal_confirmations d
          JOIN orders o ON o.order_id=d.order_id AND o.order_type='tenant_annual_fee' AND o.payment_status='paid'
          LEFT JOIN partner_bonus_order_snapshots s ON s.order_id=d.order_id
          WHERE d.buyer_uid=u.line_id AND (s.order_id IS NOT NULL OR d.deal_type='manual_roster_receipt')
          ORDER BY d.confirmed_at,d.order_id LIMIT 1),
        (SELECT e.parent FROM edges e WHERE e.child=u.line_id),
        CASE WHEN b.supplement_confirmed THEN b.parent END,
        (SELECT a.parent FROM paid_applications a WHERE a.child=u.line_id),
        CASE WHEN r.parent_key<>'@upline' AND instr(r.source_ref,'；名冊推薦關係已確認：')>0
          AND NOT EXISTS(SELECT 1 FROM claims c WHERE c.child=b.uid) THEN r.parent_key END
      )) AS original_referrer,
      (SELECT m.name FROM partner_attribution_events a LEFT JOIN users m ON m.line_id=a.manager_uid
        WHERE a.target_uid=u.line_id AND datetime(a.effective_at)<=datetime('now') AND datetime(a.verified_at)<=datetime('now')
        ORDER BY a.effective_at DESC,a.verified_at DESC,a.id DESC LIMIT 1) AS current_manager,
      EXISTS(SELECT 1 FROM partner_org_roster n WHERE n.node_key=u.line_id
        AND instr(n.source_ref,'；名冊獨立已確認：')>0) AS roster_independent,
      EXISTS(SELECT 1 FROM partner_bonus_deal_confirmations d WHERE d.buyer_uid=b.uid AND d.recruiter_uid=b.parent) AS credited,
      EXISTS(SELECT 1 FROM visible e
        WHERE e.parent=b.uid AND (NOT b.scoped OR e.listed) AND instr(b.path,'|'||e.child||'|')=0) AS has_children
    FROM branch b LEFT JOIN users u ON u.line_id=b.uid LEFT JOIN roster r ON r.node_key=b.uid WHERE u.line_id IS NOT NULL OR length(r.alias)>0 ORDER BY b.level,u.member_number,b.uid
  `).bind(memberId,depth,MAX_NODES+1,view,Number(canBrowse===true && view==='referral')).all()).results;
  if (!rows.length) throw new ShopError('查不到這位會員',404);
  const limited = rows.length > MAX_NODES;
  const displayed = rows.slice(0,MAX_NODES);
  const [payment, unplaced] = await Promise.all([
    readOrganizationPayments(db,memberId,displayed.map(row=>row.uid),view==='referral'),
    view==='placement' ? [] : db.prepare(`SELECT coalesce(u.name,r.alias) AS name FROM partner_org_roster r
      LEFT JOIN users u ON r.node_key=u.line_id WHERE r.root_uid=? AND r.parent_key='' ORDER BY name LIMIT 240`).bind(memberId).all()
      .then(result=>result.results.map(r=>r.name).filter(Boolean))
  ]);
  const byId = new Map();
  for (const row of displayed) {
    const paymentStatus=payment.statusById.get(row.uid)||'unknown';
    const node = {name:row.name || '會員',number:row.member_number || '',independent:Boolean(row.crm_project_independent_at),
      rosterIndependent:Boolean(row.roster_independent),
      status:row.verified ? 'verified' : row.roster_confirmed ? 'roster_confirmed' : 'reported',
      credited:Boolean(view==='referral' && row.verified && row.credited),hasChildren:Boolean(row.has_children),children:[],
      placementSide:['left','right'].includes(row.placement_side) ? row.placement_side : '',
      placementTransferred:row.transfer_parent!=null,placementParent:row.transfer_parent||'',
      transferredCount:Number(row.transferred_count),
      originalReferrer:row.original_referrer || '',currentManager:row.current_manager || '',paymentStatus};
    byId.set(row.uid,node);
    if (row.parent) byId.get(row.parent)?.children.push(node);
  }
  return {root:byId.get(memberId),limited,depth,unplaced,paymentCounts:payment.paymentCounts,reportedUpline:view==='referral' ? rows[0].reported_upline||null : null};
}

