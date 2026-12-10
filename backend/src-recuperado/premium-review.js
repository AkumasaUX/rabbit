// V6.8: release review gate. No commercial archive has been independently approved for this release.
// This gate is separate from ZIP structure, integrity and admin authorization.
export function approvedDeliverable(row) { return false; }
export async function checkPremiumSchema(env) {
  const names=['delivery_profiles','premium_deliverables','premium_activations','premium_entitlements','premium_tutorials'];
  const r=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN (?,?,?,?,?)").bind(...names).all();
  if(r.results.length===0)return 'legacy';
  return r.results.length===names.length?'premium':'partial';
}
export async function premiumPurchaseBlocked(env, productId) {
  const schema=await checkPremiumSchema(env);
  if(schema==='legacy') return false;
  if(schema!=='premium') return true;
  const row=await env.DB.prepare('SELECT delivery_type FROM delivery_profiles WHERE product_id=?').bind(productId).first();
  return row?.delivery_type==='premium_zip';
}
