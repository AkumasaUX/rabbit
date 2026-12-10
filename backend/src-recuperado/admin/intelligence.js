// V6.8 pre-release: dual-schema administrative reporting only. No payment or entitlement mutations.
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const rows=async(db,sql,args=[]) => (await db.prepare(sql).bind(...args).all()).results;
const one=async(db,sql,args=[])=>await db.prepare(sql).bind(...args).first();
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
const day=d=>fmt.format(d);
const shift=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
function midnight(d){ // Resolve local midnight using IANA zone, including historical offsets.
 const target=Date.parse(d+'T00:00:00Z');let guess=target;
 const f=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 for(let i=0;i<3;i++){const p=Object.fromEntries(f.formatToParts(new Date(guess)).map(x=>[x.type,x.value]));const wall=Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);guess+=target-wall;}
 return new Date(guess).toISOString();
}
function validDay(s){return /^\d{4}-\d{2}-\d{2}$/.test(s||'')&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
export function period(q,now=new Date()){
 const today=day(now), tomorrow=shift(today,1),month=today.slice(0,7)+'-01', year=today.slice(0,4)+'-01-01';
 const prevMonth=shift(month,-1).slice(0,7)+'-01', week=shift(today,-((new Date(today+'T12:00:00Z').getUTCDay()+6)%7));
 let from,to=tomorrow; switch(q.get('period')||'today'){
 case 'today':from=today;break;case 'yesterday':from=shift(today,-1);to=today;break;
 case '7':from=shift(today,-6);break;case '15':from=shift(today,-14);break;case '30':from=shift(today,-29);break;
 case 'week':from=week;break;case 'month':from=month;break;case 'lastmonth':from=prevMonth;to=month;break;case 'year':from=year;break;
 case 'all':return {from:null,to:null,lo:'0001-01-01T00:00:00Z',hi:'9999-12-31T23:59:59Z'};
 case 'custom':from=q.get('from');const end=q.get('to');if(!validDay(from)||!validDay(end)||from>end||from<'2000-01-01'||end>'2099-12-31')throw new Error('Período inválido');to=shift(end,1);break;
 default:throw new Error('Período inválido');}
 return {from,to:shift(to,-1),lo:midnight(from),hi:midnight(to)};
}
const range=(col)=>`julianday(${col})>=julianday(?) AND julianday(${col})<julianday(?)`;
// One paid timestamp per order; payment row counts are kept separately. No fallback to order creation for undated sales.
const LEGACY_CTE=`WITH base AS (SELECT o.id,o.user_id,o.total_cents,o.status AS order_status,o.created_at,
 (SELECT MIN(p.paid_at) FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents AND julianday(p.paid_at) IS NOT NULL) AS paid_at,
 CASE WHEN o.status='paid' AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents) THEN 1 ELSE 0 END AS confirmed,
 (SELECT COUNT(*) FROM payments p WHERE p.order_id=o.id) AS attempts,
 (SELECT COUNT(*) FROM payments p WHERE p.order_id=o.id AND p.status='failed') AS failed_attempts,
 COALESCE((SELECT p.status FROM payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC,p.id DESC LIMIT 1),o.status) AS latest_payment
 FROM orders o), items AS (SELECT order_id,product_id,COUNT(*) AS copies,SUM(price_cents) AS item_cents FROM order_items GROUP BY order_id,product_id),
 delivery AS (SELECT b.id AS order_id,b.user_id,b.created_at,b.paid_at,b.confirmed,i.product_id,i.copies,i.item_cents,pr.name AS product_name,
 CASE WHEN fs.order_id IS NOT NULL THEN 'hosted' ELSE 'standard' END AS delivery_type,
 CASE WHEN b.confirmed=0 THEN 'unpaid' WHEN fs.order_id IS NOT NULL THEN CASE WHEN fi.active=1 THEN 'available' ELSE 'pending' END
 ELSE CASE WHEN EXISTS(SELECT 1 FROM product_versions pv WHERE pv.product_id=i.product_id) THEN 'unverified' ELSE 'pending' END END AS delivery_status,
 fs.template_id AS version,NULL AS size_bytes,NULL AS sha256,NULL AS deliverable_id,fi.created_at AS released_at,
 NULL AS downloads,NULL AS last_download,NULL AS integrity_failures
 FROM base b JOIN items i ON i.order_id=b.id JOIN products pr ON pr.id=i.product_id LEFT JOIN factory_snapshots fs ON fs.order_id=b.id AND fs.product_id=i.product_id LEFT JOIN factory_instances fi ON fi.order_id=b.id AND fi.product_id=i.product_id)`;
const PREMIUM_CTE=`WITH base AS (SELECT o.id,o.user_id,o.total_cents,o.status AS order_status,o.created_at,
 (SELECT MIN(p.paid_at) FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents AND julianday(p.paid_at) IS NOT NULL) AS paid_at,
 CASE WHEN o.status='paid' AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents) THEN 1 ELSE 0 END AS confirmed,
 (SELECT COUNT(*) FROM payments p WHERE p.order_id=o.id) AS attempts,
 (SELECT COUNT(*) FROM payments p WHERE p.order_id=o.id AND p.status='failed') AS failed_attempts,
 COALESCE((SELECT p.status FROM payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC,p.id DESC LIMIT 1),o.status) AS latest_payment
 FROM orders o), items AS (SELECT order_id,product_id,COUNT(*) AS copies,SUM(price_cents) AS item_cents FROM order_items GROUP BY order_id,product_id),
 delivery AS (SELECT b.id AS order_id,b.user_id,b.created_at,b.paid_at,b.confirmed,i.product_id,i.copies,i.item_cents,pr.name AS product_name,
 CASE WHEN fs.order_id IS NOT NULL THEN 'hosted' WHEN dp.delivery_type='premium_zip' OR pe.order_id IS NOT NULL THEN 'premium_zip' ELSE 'standard' END AS delivery_type,
 CASE WHEN b.confirmed=0 THEN 'unpaid' WHEN fs.order_id IS NOT NULL THEN CASE WHEN fi.active=1 THEN 'available' ELSE 'pending' END
 WHEN dp.delivery_type='premium_zip' OR pe.order_id IS NOT NULL THEN CASE WHEN pd.id IS NOT NULL THEN 'blocked' ELSE 'pending' END
 ELSE CASE WHEN EXISTS(SELECT 1 FROM product_versions pv WHERE pv.product_id=i.product_id) THEN 'unverified' ELSE 'pending' END END AS delivery_status,
 COALESCE(pd.version,fs.template_id) AS version,pd.size_bytes,pd.sha256,pd.id AS deliverable_id,pe.created_at AS released_at,
 CASE WHEN pd.id IS NOT NULL THEN (SELECT COUNT(*) FROM audit_logs a WHERE a.user_id=b.user_id AND a.action='premium.download' AND json_extract(CASE WHEN json_valid(a.details) THEN a.details ELSE '{}' END,'$.deliverable_id')=pd.id) END AS downloads,
 CASE WHEN pd.id IS NOT NULL THEN (SELECT MAX(a.created_at) FROM audit_logs a WHERE a.user_id=b.user_id AND a.action='premium.download' AND json_extract(CASE WHEN json_valid(a.details) THEN a.details ELSE '{}' END,'$.deliverable_id')=pd.id) END AS last_download,
 CASE WHEN pd.id IS NOT NULL THEN (SELECT COUNT(*) FROM audit_logs a WHERE a.user_id=b.user_id AND a.action='premium.integrity_failure' AND json_extract(CASE WHEN json_valid(a.details) THEN a.details ELSE '{}' END,'$.deliverable_id')=pd.id) END AS integrity_failures
 FROM base b JOIN items i ON i.order_id=b.id JOIN products pr ON pr.id=i.product_id LEFT JOIN factory_snapshots fs ON fs.order_id=b.id AND fs.product_id=i.product_id LEFT JOIN factory_instances fi ON fi.order_id=b.id AND fi.product_id=i.product_id LEFT JOIN delivery_profiles dp ON dp.product_id=i.product_id LEFT JOIN premium_entitlements pe ON pe.order_id=b.id AND pe.product_id=i.product_id LEFT JOIN premium_deliverables pd ON pd.id=pe.deliverable_id AND pd.product_id=i.product_id)`;
function buildRoute(CTE, premium){
const co=(sql)=>CTE+' '+sql;
const n=(v)=>Number(v)||0;
const paidFilter=p=>p.from?`confirmed=1 AND ${range('paid_at')}`:'confirmed=1';
const dates=p=>[p.lo,p.hi];
const paidArgs=p=>p.from?dates(p):[];
function paging(q){const page=Number(q.get('page')||1);if(!Number.isSafeInteger(page)||page<1||page>100000)throw new Error('Página inválida');return {page,limit:50,offset:(page-1)*50};}
function queryText(q){const s=(q.get('q')||'').trim();if(s.length>254)throw new Error('Busca muito longa');return s;}
const search=(s)=>'%'+s.replace(/[\\%_]/g,'\\$&')+'%';
const dateLocal=(v)=>{const d=new Date(String(v).includes('T')?v:String(v).replace(' ','T')+'Z');return Number.isFinite(d.getTime())?day(d):null;};
async function dashboard(db,p){
 const a=dates(p), b=paidArgs(p);
 const [sales,orders,attempts,customers,delivery,seriesRaw,undated]=await Promise.all([
 one(db,co(`SELECT COUNT(*) sales,COALESCE(SUM(total_cents),0) revenue_cents FROM base WHERE ${paidFilter(p)}`),b),
 one(db,co(`SELECT COUNT(*) orders,COUNT(CASE WHEN confirmed=1 THEN 1 END) cohort_paid,COUNT(CASE WHEN confirmed=0 AND order_status<>'paid' AND latest_payment='pending' THEN 1 END) pending,COUNT(CASE WHEN confirmed=0 AND order_status<>'paid' AND latest_payment='expired' THEN 1 END) expired,COUNT(CASE WHEN confirmed=0 AND order_status<>'paid' AND latest_payment='cancelled' THEN 1 END) cancelled,COUNT(CASE WHEN confirmed=0 AND order_status<>'paid' AND latest_payment='failed' THEN 1 END) failed FROM base WHERE ${range('created_at')}`),a),
 one(db,`SELECT COUNT(*) attempts,COUNT(CASE WHEN status='failed' THEN 1 END) failed_attempts FROM payments WHERE ${range('created_at')}`,a),
 one(db,`SELECT COUNT(*) new_customers FROM users WHERE role='customer' AND ${range('created_at')}`,a),
 rows(db,co(`SELECT delivery_status,COUNT(*) total FROM delivery WHERE ${paidFilter(p)} GROUP BY delivery_status`),b),
 // Group by UTC hour to bound response size; converted in JS using IANA zone. Historical offsets in this zone are hour-aligned for modern records.
 rows(db,co(`SELECT strftime('%Y-%m-%dT%H:00:00Z',paid_at) hour,COUNT(*) sales,SUM(total_cents) revenue_cents FROM base WHERE ${paidFilter(p)} AND julianday(paid_at)>=julianday(?) GROUP BY hour ORDER BY hour`),[...b,new Date(Date.now()-366*86400000).toISOString()]),
 one(db,co('SELECT COUNT(*) total FROM base WHERE confirmed=1 AND paid_at IS NULL'))]);
 const daily=new Map(),hours=Array(24).fill(0);const hourFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'});
 for(const r of seriesRaw){const d=dateLocal(r.hour);if(!d)continue;const x=daily.get(d)||{date:d,sales:0,revenue_cents:0};x.sales+=n(r.sales);x.revenue_cents+=n(r.revenue_cents);daily.set(d,x);hours[Number(hourFormat.format(new Date(r.hour)))]+=n(r.sales);}
 return {period:p,...sales,...orders,...attempts,...customers,delivery,undated_sales:undated.total,net_cents:null,ticket_cents:sales.sales?sales.revenue_cents/sales.sales:null,conversion:orders.orders?orders.cohort_paid/orders.orders:null,daily:[...daily.values()],hours,series_limit_days:366};
}
async function products(db,p,q){const pg=paging(q),s=queryText(q);const b=paidArgs(p);const t=period(new URLSearchParams('period=today')),w=period(new URLSearchParams('period=week')),m=period(new URLSearchParams('period=month')),y=period(new URLSearchParams('period=year'));
 const filter=` WHERE pr.name LIKE ? ESCAPE '\\' OR pr.id=?`;
 const sorts={copies:'copies DESC',revenue:'revenue_cents DESC',pending:'pending DESC',conversion:'CASE WHEN orders>0 THEN 1.0*cohort_paid/orders ELSE -1 END DESC',problems:'problems DESC'};const sort=sorts[q.get('sort')||'copies'];if(!sort)throw new Error('Filtro inválido');
 const data=await rows(db,co(`SELECT pr.id,pr.name,pr.price_cents,pr.active,
 COALESCE(SUM(CASE WHEN ${paidFilter(p)} THEN copies ELSE 0 END),0) copies,
 COALESCE(SUM(CASE WHEN ${paidFilter(p)} THEN item_cents ELSE 0 END),0) revenue_cents,
 ${[['today',t],['week',w],['month',m],['year',y]].map(([k])=>`COALESCE(SUM(CASE WHEN confirmed=1 AND ${range('paid_at')} THEN copies ELSE 0 END),0) ${k}`).join(',')},
 COALESCE(SUM(CASE WHEN confirmed=1 THEN copies ELSE 0 END),0) lifetime,MAX(CASE WHEN confirmed=1 THEN paid_at END) last_sale,
 COUNT(DISTINCT CASE WHEN ${paidFilter(p)} THEN user_id END) customers,
 COUNT(CASE WHEN ${range('d.created_at')} THEN 1 END) orders,COUNT(CASE WHEN ${range('d.created_at')} AND confirmed=1 THEN 1 END) cohort_paid,
 COUNT(CASE WHEN ${range('d.created_at')} AND confirmed=0 AND EXISTS(SELECT 1 FROM base b WHERE b.id=d.order_id AND b.latest_payment='pending') THEN 1 END) pending,
 COUNT(CASE WHEN ${paidFilter(p)} AND delivery_status='available' THEN 1 END) available,
 COUNT(CASE WHEN ${paidFilter(p)} AND delivery_status IN ('pending','blocked') THEN 1 END) problems
 FROM products pr LEFT JOIN delivery d ON d.product_id=pr.id${filter} GROUP BY pr.id ORDER BY ${sort},pr.id LIMIT ? OFFSET ?`),[...b,...b,...dates(t),...dates(w),...dates(m),...dates(y),...b,...dates(p),...dates(p),...dates(p),...b,...b,search(s),s,pg.limit+1,pg.offset]);
 return {items:data.slice(0,pg.limit),more:data.length>pg.limit,page:pg.page};}
async function customers(db,q){const pg=paging(q),s=queryText(q),args=[];
 const where=["u.role='customer'"];if(s){where.push(`(u.email LIKE ? ESCAPE '\\' OR u.id=? OR u.name LIKE ? ESCAPE '\\' OR EXISTS(SELECT 1 FROM orders o WHERE o.user_id=u.id AND o.id=?))`);args.push(search(s),s,search(s),s);}
 const data=await rows(db,`SELECT u.id,u.name,u.email,u.status,u.created_at,
 (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) AS order_count,
 (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id AND o.status='paid' AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents)) AS purchase_count
 FROM users u WHERE ${where.join(' AND ')} ORDER BY CASE WHEN u.email=? COLLATE NOCASE THEN 0 ELSE 1 END,u.created_at DESC,u.id LIMIT ? OFFSET ?`,[...args,s,pg.limit+1,pg.offset]);return {items:data.slice(0,pg.limit),more:data.length>pg.limit,page:pg.page};}
async function orderList(db,q,p,customer=null){const pg=paging(q),s=queryText(q),status=q.get('status')||'',product=(q.get('product')||'').trim();const conditions=[],args=[];
 if(customer){conditions.push('b.user_id=?');args.push(customer);}else if(p.from){conditions.push(range('b.created_at'));args.push(...dates(p));}
 const hasStock=!!await one(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='stock_orders'");
 if(s){conditions.push("(u.email LIKE ? ESCAPE '\\' OR b.id=? OR u.name LIKE ? ESCAPE '\\')");args.push(search(s),s,search(s));}
 if(product){const normal="EXISTS(SELECT 1 FROM items i JOIN products pr ON pr.id=i.product_id WHERE i.order_id=b.id AND (i.product_id=? OR pr.name LIKE ? ESCAPE '\\'))";const stock="EXISTS(SELECT 1 FROM stock_orders so WHERE so.order_id=b.id AND (so.offer_id=? OR so.offer_name LIKE ? ESCAPE '\\'))";conditions.push(hasStock?`(${normal} OR ${stock})`:normal);args.push(product,search(product));if(hasStock)args.push(product,search(product));}
 for(const [key,op] of [['min','>='],['max','<=']]){const v=q.get(key);if(v!==null&&v!==''){if(!/^\d{1,9}$/.test(v))throw new Error('Filtro inválido');conditions.push('b.total_cents '+op+' ?');args.push(Number(v));}}
 const ds=q.get('delivery')||'';if(ds){if(!['available','pending','blocked','unverified','unpaid'].includes(ds))throw new Error('Filtro inválido');conditions.push('EXISTS(SELECT 1 FROM delivery d WHERE d.order_id=b.id AND d.delivery_status=?)');args.push(ds);}
 if(status){if(!['paid','pending','expired','cancelled','failed','unverified'].includes(status))throw new Error('Status inválido');conditions.push(status==='paid'?'b.confirmed=1':status==='unverified'?"b.confirmed=0 AND b.order_status='paid'":"b.confirmed=0 AND b.latest_payment=? AND b.order_status<>'paid'");if(!['paid','unverified'].includes(status))args.push(status);}
 const data=await rows(db,co(`SELECT b.*,u.name AS customer_name,u.email,COALESCE((SELECT group_concat(pr.name || ' × ' || i.copies,' | ') FROM items i JOIN products pr ON pr.id=i.product_id WHERE i.order_id=b.id),${hasStock?"(SELECT so.offer_name || ' × ' || so.quantity FROM stock_orders so WHERE so.order_id=b.id)":'NULL'}) products,(SELECT provider_payment_id FROM payments p WHERE p.order_id=b.id ORDER BY p.created_at DESC,p.id DESC LIMIT 1) transaction_id,(SELECT group_concat(DISTINCT delivery_status) FROM delivery d WHERE d.order_id=b.id) delivery_states FROM base b JOIN users u ON u.id=b.user_id WHERE ${conditions.length?conditions.join(' AND '):'1=1'} ORDER BY b.created_at DESC,b.id LIMIT ? OFFSET ?`),[...args,pg.limit+1,pg.offset]);return {items:data.slice(0,pg.limit),more:data.length>pg.limit,page:pg.page};}
async function deliveries(db,q,p,customer=null){const pg=paging(q),status=q.get('status')||'',s=queryText(q);let conditions=['d.confirmed=1'],args=[];if(customer){conditions.push('d.user_id=?');args.push(customer)}else if(p.from){conditions.push(range('d.paid_at'));args.push(...dates(p));}if(status){if(!['available','pending','blocked','unverified'].includes(status))throw new Error('Status inválido');conditions.push('delivery_status=?');args.push(status);}if(s){conditions.push('(u.email=? COLLATE NOCASE OR d.order_id=? OR d.product_name LIKE ? ESCAPE \'\\\')');args.push(s,s,search(s));}
 const data=await rows(db,co(`SELECT d.order_id,d.product_id,d.product_name,d.paid_at,d.delivery_type,d.delivery_status,d.version,d.size_bytes,d.sha256,d.released_at,d.downloads,d.last_download,d.integrity_failures,u.name AS customer_name,u.email FROM delivery d JOIN users u ON u.id=d.user_id WHERE ${conditions.join(' AND ')} ORDER BY d.paid_at DESC,d.order_id,d.product_id LIMIT ? OFFSET ?`),[...args,pg.limit+1,pg.offset]);return {items:data.slice(0,pg.limit),more:data.length>pg.limit,page:pg.page};}
async function detail(db,id,q){const user=await one(db,"SELECT id,name,email,status,created_at,(SELECT MAX(created_at) FROM sessions WHERE user_id=users.id) last_session FROM users WHERE role='customer' AND id=?",[id]);if(!user)return null;
 const summary=await one(db,co(`SELECT COUNT(*) orders,COUNT(CASE WHEN confirmed=1 THEN 1 END) sales,COALESCE(SUM(CASE WHEN confirmed=1 THEN total_cents ELSE 0 END),0) revenue_cents,COALESCE(SUM(attempts),0) attempts,COALESCE(SUM(failed_attempts),0) failed_attempts,COUNT(CASE WHEN confirmed=0 AND order_status<>'paid' AND latest_payment='pending' THEN 1 END) pending,COUNT(CASE WHEN confirmed=0 AND order_status<>'paid' AND latest_payment='expired' THEN 1 END) expired,COUNT(CASE WHEN confirmed=0 AND order_status<>'paid' AND latest_payment='cancelled' THEN 1 END) cancelled,MIN(CASE WHEN confirmed=1 THEN paid_at END) first_sale,MAX(CASE WHEN confirmed=1 THEN paid_at END) last_sale FROM base WHERE user_id=?`),[id]);
 const notes=await rows(db,`SELECT a.created_at,u.name AS administrator,json_extract(a.details,'$.note') note,json_extract(a.details,'$.state') state FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id WHERE a.action='support.note' AND json_extract(CASE WHEN json_valid(a.details) THEN a.details ELSE '{}' END,'$.customer_id')=? ORDER BY a.created_at DESC,a.id DESC LIMIT 50`,[id]);
 const pg=paging(q);const attempts=await rows(db,`SELECT p.id,p.order_id,p.provider,p.provider_payment_id,p.external_id,p.amount_cents,p.status,p.created_at,p.paid_at FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.user_id=? ORDER BY p.created_at DESC,p.id LIMIT ? OFFSET ?`,[id,pg.limit+1,pg.offset]);
 return {user,summary,notes,orders:await orderList(db,q,null,id),deliveries:await deliveries(db,q,null,id),payments:{items:attempts.slice(0,pg.limit),more:attempts.length>pg.limit,page:pg.page}};}
return async function routeHandler(request,env,path,admin){
 const q=new URL(request.url).searchParams,db=env.DB,route=path.slice('/admin/intelligence/'.length);
 try{
 if(route==='note'&&request.method==='POST'){
  const raw=await request.text();if(raw.length>4000)return json({error:'Nota muito longa'},400);let body;try{body=JSON.parse(raw)}catch{return json({error:'JSON inválido'},400)}
  const note=typeof body?.note==='string'?body.note.trim():'',id=body?.customer_id,state=body?.state;if(!note||note.length>1000||typeof id!=='string'||id.length>100||!['open','resolved'].includes(state))return json({error:'Nota inválida'},400);
  if(!await one(db,"SELECT id FROM users WHERE id=? AND role='customer'",[id]))return json({error:'Cliente não encontrado'},404);
  await db.prepare('INSERT INTO audit_logs(id,user_id,action,details) VALUES(?,?,?,?)').bind(crypto.randomUUID(),admin.id,'support.note',JSON.stringify({customer_id:id,note,state})).run();return json({success:true},201);
 }
 if(request.method!=='GET')return json({error:'Método não permitido'},405);
 if(route==='versions'){
  const pg=paging(q),s=queryText(q);
  if(!premium)return json({schema:'legacy',items:[],page:pg.page,more:false});
  const data=await rows(db,co(`SELECT pd.id,pd.product_id,pr.name AS product_name,pd.version,pd.status,'pending_review' AS review_status,pd.size_bytes,pd.sha256,pd.created_at,
    (SELECT MAX(pa.activated_at) FROM premium_activations pa WHERE pa.deliverable_id=pd.id) AS activated_at,
    COALESCE((SELECT SUM(d.copies) FROM delivery d WHERE d.confirmed=1 AND d.deliverable_id=pd.id),0) AS copies
    FROM premium_deliverables pd JOIN products pr ON pr.id=pd.product_id
    WHERE pr.name LIKE ? ESCAPE '\\' OR pr.id=? ORDER BY pd.created_at DESC,pd.id LIMIT ? OFFSET ?`),[search(s),s,pg.limit+1,pg.offset]);
  return json({schema:'premium',items:data.slice(0,pg.limit),page:pg.page,more:data.length>pg.limit});
 }
 if(route==='customers')return json(await customers(db,q));
 if(route==='customer'){const id=q.get('id')||'';if(!id||id.length>100)return json({error:'ID inválido'},400);const d=await detail(db,id,q);return d?json(d):json({error:'Cliente não encontrado'},404);}
 if(route==='orders'&&!q.has('period'))q.set('period','all');
 const p=period(q);
 if(route==='dashboard')return json(await dashboard(db,p));
 if(route==='products')return json(await products(db,p,q));
 if(route==='orders')return json(await orderList(db,q,p));
 if(route==='deliveries')return json(await deliveries(db,q,p));
 if(route==='alerts'){
  const counts=await rows(db,co(`SELECT delivery_status AS kind,COUNT(*) total FROM delivery WHERE confirmed=1 AND delivery_status IN ('pending','blocked','unverified') GROUP BY delivery_status`));
  const long=await one(db,co("SELECT COUNT(*) total FROM base WHERE confirmed=0 AND order_status<>'paid' AND latest_payment='pending' AND julianday(created_at)<julianday('now','-1 day')"));
  const integrity=premium?await one(db,"SELECT COUNT(*) total FROM audit_logs WHERE action='premium.integrity_failure'"):{total:null};
  return json({counts,long_pending:long.total,integrity_events:integrity.total,scope:'historical_current'});
 }
 return json({error:'Rota não encontrada'},404);
 }catch(e){if(['Período inválido','Página inválida','Busca muito longa','Status inválido','Filtro inválido'].includes(e.message))return json({error:e.message},400);throw e;}
}

}
const legacyRoute=buildRoute(LEGACY_CTE,false), premiumRoute=buildRoute(PREMIUM_CTE,true);
const premiumTables=['delivery_profiles','premium_deliverables','premium_activations','premium_entitlements','premium_tutorials'];
export async function intelligenceRoute(request,env,path,admin){
 // This dispatcher is called only after requireAdmin in admin/routes.js. Never creates tables.
 const found=await rows(env.DB,"SELECT name FROM sqlite_master WHERE type='table' AND name IN (?,?,?,?,?)",premiumTables);
 if(found.length!==0&&found.length!==premiumTables.length)return json({error:'Schema premium incompleto; revise a migration 0005. Nenhum dado alterado.'},503);
 return (found.length===premiumTables.length?premiumRoute:legacyRoute)(request,env,path,admin);
}
