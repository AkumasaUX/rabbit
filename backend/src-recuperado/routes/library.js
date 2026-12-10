import { allowAttempt } from '../auth/limits.js';
import { getSession } from '../auth/session.js';
const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const EXCL=(col)=>` AND NOT EXISTS(SELECT 1 FROM delivery_profiles dp WHERE dp.product_id=${col} AND dp.delivery_type='premium_zip')`;
const PAID_TIME=`(SELECT MAX(julianday(pmt.paid_at)) FROM payments pmt WHERE pmt.order_id=o.id AND pmt.status='paid' AND pmt.amount_cents=o.total_cents)`;
const VALID_WINDOW=`${PAID_TIME} > julianday('now','-24 hours') AND ${PAID_TIME} <= julianday('now')`;
const noTable=e=>/no such table/i.test(String(e?.message||e));
async function withPremiumGuard(run){try{return await run(true)}catch(e){if(!noTable(e))throw e;return await run(false)}}
export async function libraryRoute(request,env,path) {
 if(request.method !== 'GET') return json({error:'Method not allowed'},405);
 const user = await getSession(env,request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]);
 if(!user) return json({error:'Unauthorized'},401);
 if(user.role !== 'customer') return json({error:'Access denied'},403);
 if(path === '/library/orders') {
 const data=await env.DB.prepare(`SELECT o.id AS order_id,o.status,o.total_cents,o.created_at,p.id AS product_id,p.name,COUNT(i.id) AS quantity,SUM(i.price_cents) AS item_total_cents,datetime(${PAID_TIME}) AS paid_at FROM orders o JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id WHERE o.user_id=? GROUP BY o.id,p.id ORDER BY o.created_at DESC,o.id,p.id`).bind(user.id).all();
 return json({orders:data.results});
 }
 if(path === '/library/products') {
 const data = await withPremiumGuard(g=>env.DB.prepare(`SELECT p.id,p.name,p.image_url, MAX(CASE WHEN EXISTS(SELECT 1 FROM product_versions v WHERE v.product_id=p.id) AND NOT EXISTS(SELECT 1 FROM factory_snapshots f WHERE f.product_id=p.id AND f.order_id=o.id) AND ${VALID_WINDOW} THEN 1 ELSE 0 END) AS has_file,datetime(MAX(CASE WHEN NOT EXISTS(SELECT 1 FROM factory_snapshots f WHERE f.product_id=p.id AND f.order_id=o.id) THEN ${PAID_TIME} END),'+24 hours') AS download_until FROM orders o JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id WHERE o.user_id=? AND o.status='paid'${g?EXCL('p.id'):''} GROUP BY p.id`).bind(user.id).all());
 return json({products:data.results});
 }
 const id=path.match(/^\/library\/download\/([a-f0-9-]{36})$/)?.[1];
 if(!id) return json({error:'Not found'},404);
 if(!await allowAttempt(env,'download:'+user.id,60)) return json({error:'Muitos downloads seguidos. Aguarde alguns minutos.'},429);
 const version=await withPremiumGuard(g=>env.DB.prepare(`SELECT v.storage_key FROM product_versions v WHERE v.product_id=? ${g?EXCL('v.product_id'):''} AND EXISTS(SELECT 1 FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.user_id=? AND o.status='paid' AND ${VALID_WINDOW} AND i.product_id=v.product_id AND NOT EXISTS(SELECT 1 FROM factory_snapshots f WHERE f.order_id=o.id AND f.product_id=i.product_id)) ORDER BY v.created_at DESC,v.id DESC LIMIT 1`).bind(id,user.id).first());
 if(!version) return json({error:'File not available'},404);
 const object=await env.STORAGE.get(version.storage_key);
 if(!object) return json({error:'File not available'},404);
 return new Response(object.body,{headers:{'Content-Type':'application/zip','Content-Disposition':`attachment; filename="rabbitahead-${id}.zip"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
