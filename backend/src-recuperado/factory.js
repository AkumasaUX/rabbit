import {studioFields, socialHosts, validSocial, validPrice, renderStudio, renderStudio632, renderStudio633, renderStudio634} from './studio-render.js';
import {getSession} from './auth/session.js';
import {allowAttempt} from './auth/limits.js';

const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
const FIELD_LIMITS=Object.freeze({
  name:80,bio:600,button:60,url:500,username:60,profile_image:48000,banner_image:48000,
  plan_1_name:14,plan_1_price:12,plan_2_name:14,plan_2_price:12,plan_3_name:14,plan_3_price:12,
  photos_count:8,videos_count:8,likes_count:8,posts_count:8,media_count:8,
  instagram_url:500,x_url:500,tiktok_url:500,...studioFields
});
const GENERIC_DEFAULTS=Object.freeze({name:'Meu perfil',bio:'',button:'Saiba mais',url:'',username:'',profile_image:'',banner_image:''});
const URL_FIELDS=new Set(['url','instagram_url','x_url','tiktok_url']);
const IMAGE_FIELDS=new Set(['profile_image','banner_image']);
const COUNT_FIELDS=new Set(['photos_count','videos_count','likes_count','posts_count','media_count']);
const PRICE_FIELDS=new Set(['plan_1_price','plan_2_price','plan_3_price']);
const SOCIAL_HOSTS={instagram_url:['instagram.com'],x_url:['x.com','twitter.com'],tiktok_url:['tiktok.com']};
const JPEG=/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/;

export class FactoryConfigError extends Error {}
function validJpeg(v){try{const a=atob(v.slice('data:image/jpeg;base64,'.length));if(a.length<20||a.charCodeAt(0)!==255||a.charCodeAt(1)!==216||a.charCodeAt(a.length-2)!==255||a.charCodeAt(a.length-1)!==217)return false;let i=2,dimensions=false;while(i<a.length-2){if(a.charCodeAt(i++)!==255)return false;while(a.charCodeAt(i)===255)i++;const marker=a.charCodeAt(i++);if(marker===218)return dimensions;const len=a.charCodeAt(i)*256+a.charCodeAt(i+1);if(len<2||i+len>a.length)return false;if([192,193,194].includes(marker)){if(len<8)return false;const h=a.charCodeAt(i+3)*256+a.charCodeAt(i+4),w=a.charCodeAt(i+5)*256+a.charCodeAt(i+6);if(!w||!h||w>760||h>320)return false;dimensions=true;}i+=len;}return false}catch{return false}}

function validateUrl(key,value){
  if(!value)return;
  let u;
  try{u=new URL(value)}catch{throw new FactoryConfigError('Link HTTPS inválido')}
  if(u.protocol!=='https:'||u.username||u.password)throw new FactoryConfigError('Link HTTPS obrigatório');
  const allowed=SOCIAL_HOSTS[key];
  if(allowed&&!allowed.some(host=>u.hostname===host||u.hostname.endsWith('.'+host)))throw new FactoryConfigError('Link social não corresponde à plataforma');
}

export function validateConfig(input,master){
  if(!input||typeof input!=='object'||Array.isArray(input))throw new FactoryConfigError('Configuração inválida');
  const out={...master.defaults};
  for(const [key,value] of Object.entries(input)){
    if(!master.fields.includes(key)||!Object.hasOwn(FIELD_LIMITS,key)||typeof value!=='string'||value.length>FIELD_LIMITS[key])throw new FactoryConfigError('Campo não autorizado ou tamanho excedido');
    if(URL_FIELDS.has(key))validateUrl(key,value);
    if(Object.hasOwn(socialHosts,key)&&value&&!validSocial(key,value))throw new FactoryConfigError('Link social inválido');
    if(/^plan[123]_price$/.test(key)&&value&&!validPrice(value))throw new FactoryConfigError('Valor de plano inválido');
    if(['profile-v63','profile-v632','profile-v633','profile-v634'].includes(master.studio)&&IMAGE_FIELDS.has(key)&&value&&!validJpeg(value))throw new FactoryConfigError('Conteúdo JPEG inválido');
    if(IMAGE_FIELDS.has(key)&&value&&!JPEG.test(value))throw new FactoryConfigError('Imagem JPEG inválida');
    if(COUNT_FIELDS.has(key)&&value&&!/^[0-9.,+KkMm\s]{1,8}$/.test(value))throw new FactoryConfigError('Contador inválido');
    if(PRICE_FIELDS.has(key)&&value&&!/^(?:R\$\s*)?[0-9][0-9.,\s]{0,9}$/.test(value))throw new FactoryConfigError('Valor de exibição inválido');
    if(key==='username'&&value&&!/^@?[\p{L}\p{N}._-]{1,30}$/u.test(value))throw new FactoryConfigError('Nome de usuário inválido');
    out[key]=value;
  }
  if(['profile-v632','profile-v633','profile-v634'].includes(master.studio))for(let i=1;i<=3;i++){if(Boolean(out[`plan${i}_name`]?.trim())!==Boolean(out[`plan${i}_price`]?.trim()))throw new FactoryConfigError('Preencha nome e valor do plano ou deixe ambos vazios');}
  return out;
}

export function validateMaster(master){
  if(!master||!Array.isArray(master.fields)||master.fields.length===0||master.fields.some(key=>!Object.hasOwn(FIELD_LIMITS,key))||!master.defaults||typeof master.defaults!=='object'||Array.isArray(master.defaults))throw Error('Modelo inválido');
  if(master.studio&&!['generic','profile-v1','profile-v63','profile-v632','profile-v633','profile-v634'].includes(master.studio))throw Error('Studio inválido');
  const defaults=validateConfig(master.defaults,{fields:Object.keys(FIELD_LIMITS),defaults:GENERIC_DEFAULTS,studio:master.studio});
  if(['profile-v63','profile-v632','profile-v633','profile-v634'].includes(master.studio)&&master.fields.some(k=>COUNT_FIELDS.has(k)||/^plan_/.test(k)||k.endsWith('_url')))throw Error('Campos legados incompatíveis com profile-v63');
  return {fields:[...new Set(master.fields)],defaults,theme:['violet','blue','dark'].includes(master.theme)?master.theme:'violet',...(master.studio?{studio:master.studio}:{})};
}

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeImage=(value,className)=>typeof value==='string'&&JPEG.test(value)?`<img class="${className}" src="${esc(value)}" alt="">`:'';

function renderGeneric(master,config,demo){
  const color={violet:'#8b5cf6',blue:'#2563eb',dark:'#475569'}[master.theme]||'#8b5cf6';
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(config.name)}</title><style>*{box-sizing:border-box}body{margin:0;background:#f4f3f7;color:#242132;font:15px system-ui}main{max-width:680px;margin:0 auto;background:white;min-height:100vh;border:1px solid #e9e5ef}.brand{padding:16px 20px;font-weight:800;letter-spacing:2px;color:#5b3aa2}.cover{height:clamp(140px,35vw,240px);background:linear-gradient(135deg,${color},#ddd3f5);overflow:hidden}.cover img{width:100%;height:100%;object-fit:cover}.info{padding:0 20px 24px}.avatar{position:relative;margin-top:-48px;width:96px;height:96px;border:4px solid white;border-radius:50%;background:#e5dff1;overflow:hidden}.avatar img{width:100%;height:100%;object-fit:cover}h1{font-size:24px;margin:10px 0 2px;overflow-wrap:anywhere}.handle{color:#736d80}p{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}a,button{display:block;width:100%;text-align:center;background:${color};color:white;padding:13px;border-radius:12px;text-decoration:none;border:0;font:inherit;font-weight:700}.section{padding:18px 20px;border-top:1px solid #eee}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.tile{aspect-ratio:1;background:#efedf3;display:grid;place-items:center;border-radius:8px;color:#777}.water{padding:10px;text-align:center;color:#5b3aa2;background:#f2edf9;font-size:12px;font-weight:700}</style><main><div class="brand">RABBITAHEAD</div><div class="cover">${safeImage(config.banner_image,'banner')}</div><section class="info"><div class="avatar">${safeImage(config.profile_image,'photo')}</div><h1>${esc(config.name)}</h1>${config.username?`<div class="handle">${esc(config.username)}</div>`:''}<p>${esc(config.bio)}</p>${!demo&&config.url?`<a href="${esc(config.url)}" rel="noopener noreferrer">${esc(config.button)}</a>`:`<button disabled>${esc(config.button)}</button>`}</section>${demo?'<div class="water">RABBITAHEAD • DEMONSTRAÇÃO</div><section class="section"><strong>Exemplo de área de conteúdo</strong><p>Blocos ilustrativos — nenhum conteúdo incluído na prévia.</p><div class="grid"><div class="tile">🔒</div><div class="tile">🔒</div><div class="tile">🔒</div></div></section>':''}</main></html>`;
}

function renderProfile(master,config,demo){
  const social=[['Instagram',config.instagram_url],['X',config.x_url],['TikTok',config.tiktok_url]].filter(([,url])=>url);
  const plan=(name,price)=>name||price?`<div class="plan"><span>${esc(name||'Plano')}</span><strong>${esc(price||'')}</strong></div>`:'';
  const counter=(value,label)=>`<span><b>${esc(value||'0')}</b>${label}</span>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(config.name||'Perfil RabbitAhead')}</title><style>*{box-sizing:border-box}body{margin:0;background:#f3f0fa;color:#211a32;font:14px system-ui}main{max-width:720px;margin:auto;min-height:100vh;background:#fff}.nav{display:flex;justify-content:space-between;padding:16px 20px;font-weight:800;color:#6d35e8}.banner{height:clamp(170px,35vw,250px);background:linear-gradient(120deg,#8f6bff,#e0d6ff);overflow:hidden}.banner img{width:100%;height:100%;object-fit:cover}.profile{padding:0 20px 20px}.avatar{width:104px;height:104px;margin-top:-52px;border:4px solid #fff;border-radius:50%;background:#e7e0f4;overflow:hidden;position:relative}.avatar img{width:100%;height:100%;object-fit:cover}h1{font-size:25px;margin:9px 0 2px;overflow-wrap:anywhere}.user{color:#756b83}.bio{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55}.counts{display:flex;gap:20px;flex-wrap:wrap;border-block:1px solid #eee8f6;padding:14px 0}.counts span{font-size:12px;color:#756b83}.counts b{display:block;color:#211a32;font-size:15px}.plans{padding:20px}.plans h2{font-size:15px}.plan{display:flex;justify-content:space-between;margin:9px 0;padding:14px 18px;border-radius:999px;background:linear-gradient(90deg,#8b5cf6,#c084fc);color:#fff}.social{display:flex;gap:8px;padding:0 20px 18px;flex-wrap:wrap}.social a{color:#5d2bc3;border:1px solid #ddd5f0;border-radius:999px;padding:7px 11px;text-decoration:none}.notice{text-align:center;padding:9px;background:#f1ebff;color:#5d2bc3;font-size:11px}.tabs{display:flex;border-block:1px solid #eee8f6}.tabs span{flex:1;text-align:center;padding:13px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;padding:15px 20px}.grid div{aspect-ratio:1;border-radius:8px;background:linear-gradient(135deg,#f0ebfa,#ddd2f4);display:grid;place-items:center;color:#8f80aa}</style></head><body><main><div class="nav"><span>RABBITAHEAD</span><span>${demo?'PRÉVIA SEGURA':'PERFIL DIGITAL'}</span></div><div class="banner">${safeImage(config.banner_image,'banner-image')}</div><section class="profile"><div class="avatar">${safeImage(config.profile_image,'avatar-image')}</div><h1>${esc(config.name||'Meu perfil')}</h1><div class="user">${esc(config.username||'')}</div><p class="bio">${esc(config.bio||'')}</p>${demo?`<div class="counts">${counter(config.photos_count,'Fotos')}${counter(config.videos_count,'Vídeos')}${counter(config.likes_count,'Curtidas')}</div>`:''}</section><section class="plans"><h2>Planos exibidos no perfil</h2>${plan(config.plan_1_name,config.plan_1_price)}${plan(config.plan_2_name,config.plan_2_price)}${plan(config.plan_3_name,config.plan_3_price)}</section>${social.length?`<div class="social">${social.map(([label,url])=>demo?`<span>${label}</span>`:`<a href="${esc(url)}" rel="noopener noreferrer">${label}</a>`).join('')}</div>`:''}<div class="notice">${demo?'Demonstração RabbitAhead — sem cobrança e sem navegação externa.':'Informações configuradas pelo titular do perfil.'}</div>${demo?`<div class="tabs"><span>${esc(config.posts_count||'0')} Postagens</span><span>${esc(config.media_count||'0')} Mídias</span></div>`:''}<div class="grid"><div>🔒</div><div>🔒</div><div>🔒</div><div>🔒</div><div>🔒</div><div>🔒</div></div></main></body></html>`;
}

export function renderIndex(master,config,demo=false){return master.studio==='profile-v634'?renderStudio634(config,demo):master.studio==='profile-v633'?renderStudio633(config,demo):master.studio==='profile-v632'?renderStudio632(config,demo):master.studio==='profile-v63'?renderStudio(config,demo):master.studio==='profile-v1'?renderProfile(master,config,demo):renderGeneric(master,config,demo)}

async function masterById(env,id){
  const row=await env.DB.prepare('SELECT * FROM factory_templates WHERE id=?').bind(id).first();
  if(!row)throw Error('Modelo ausente');
  const object=await env.STORAGE.get(row.storage_key);
  if(!object)throw Error('Modelo indisponível');
  return validateMaster(await object.json());
}

export async function activeMaster(env,id){return env.DB.prepare('SELECT template_id FROM factory_active WHERE product_id=?').bind(id).first()}
export async function snapshotFor(env,id,input,options={}){
  const row=await activeMaster(env,id);
  if(!row){if(options.expectedVersion!==undefined)throw new FactoryConfigError('Modelo alterado; revise a prévia');return null;}
  if(options.requireVersion && (typeof options.expectedVersion!=='string'||options.expectedVersion!==row.template_id))throw new FactoryConfigError('Modelo alterado ou não confirmado; revise a prévia');
  const master=await masterById(env,row.template_id);
  return {template_id:row.template_id,config:JSON.stringify(validateConfig(input||{},master))};
}
export async function fulfill(env,orderId){await env.DB.prepare(`INSERT OR IGNORE INTO factory_instances(id,order_id,product_id,config) SELECT lower(hex(randomblob(16))),s.order_id,s.product_id,s.config FROM factory_snapshots s JOIN orders o ON o.id=s.order_id WHERE s.order_id=? AND o.status='paid' AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents)`).bind(orderId).run()}

export async function factoryRoute(request,env,path){
  const method=request.method;
  const publicId=path.match(/^\/index\/([a-f0-9]{32})$/)?.[1];
  if(publicId&&method==='GET'){
    const row=await env.DB.prepare(`SELECT i.config,s.template_id FROM factory_instances i JOIN factory_snapshots s USING(order_id,product_id) JOIN orders o ON o.id=i.order_id WHERE i.id=? AND i.active=1 AND o.status='paid'`).bind(publicId).first();
    if(!row)return json({error:'Index indisponível'},404);
    return new Response(renderIndex(await masterById(env,row.template_id),JSON.parse(row.config)),{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
  }

  const productId=path.match(/^\/factory\/product\/([a-zA-Z0-9-]{1,100})$/)?.[1];
  if(productId&&method==='GET'){
    const row=await env.DB.prepare('SELECT f.template_id FROM factory_active f JOIN products p ON p.id=f.product_id JOIN categories c ON c.id=p.category_id WHERE p.id=? AND p.active=1 AND c.active=1').bind(productId).first();
    if(!row)return json({error:'Modelo indisponível'},404);
    try {
      const m=await masterById(env,row.template_id);
      const session=await getSession(env,request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]);
      const defaults=['profile-v63','profile-v632','profile-v633','profile-v634'].includes(m.studio)||session?m.defaults:{name:'Meu perfil',bio:'Conheça meu trabalho',button:'Saiba mais'};
      return json({template_id:row.template_id,master:{...m,defaults:Object.fromEntries(m.fields.map(k=>[k,defaults[k]??'']))}});
    }catch{return json({error:'Modelo indisponível'},503)}
  }

  const sessionToken=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  const user=await getSession(env,sessionToken);
  if(!user)return json({error:'Unauthorized'},401);
  if(method!=='GET'&&!await allowAttempt(env,'factory:'+user.id,120))return json({error:'Limite de solicitações'},429);
  const body=async()=>{const text=await request.text();if(text.length>130000)throw Error('Limite de tamanho');return JSON.parse(text)};

  try{
    if(path==='/factory/admin/templates'&&method==='POST'&&user.role==='admin'){
      const input=await body();
      const product=await env.DB.prepare('SELECT id FROM products WHERE id=?').bind(input.product_id).first();
      if(!product)return json({error:'Produto não encontrado'},404);
      const master=validateMaster(input.master),id=crypto.randomUUID(),key=`templates/${product.id}/versions/${id}.json`;
      await env.STORAGE.put(key,JSON.stringify(master));
      await env.DB.batch([env.DB.prepare('INSERT INTO factory_templates(id,product_id,storage_key) VALUES(?,?,?)').bind(id,product.id,key),env.DB.prepare('INSERT INTO factory_active(product_id,template_id) VALUES(?,?) ON CONFLICT(product_id) DO UPDATE SET template_id=excluded.template_id').bind(product.id,id)]);
      return json({id});
    }
    if(path==='/factory/admin/instances'&&method==='GET'&&user.role==='admin')return json({instances:(await env.DB.prepare('SELECT i.id,i.order_id,i.product_id,i.active,i.created_at,u.email,s.template_id FROM factory_instances i JOIN orders o ON o.id=i.order_id JOIN users u ON u.id=o.user_id JOIN factory_snapshots s USING(order_id,product_id) ORDER BY i.created_at DESC LIMIT 200').all()).results});
    if(path==='/factory/admin/retry'&&method==='POST'&&user.role==='admin'){const input=await body();await fulfill(env,input.order_id);return json({ok:true})}
    if(user.role!=='customer')return json({error:'Access denied'},403);
    if(path==='/factory/mine'&&method==='GET'){
      const pending=await env.DB.prepare("SELECT DISTINCT s.order_id FROM factory_snapshots s JOIN orders o ON o.id=s.order_id WHERE o.user_id=? AND o.status='paid'").bind(user.id).all();
      for(const row of pending.results)await fulfill(env,row.order_id);
      return json({instances:(await env.DB.prepare("SELECT i.*,p.name,p.image_url FROM factory_instances i JOIN orders o ON o.id=i.order_id JOIN products p ON p.id=i.product_id WHERE o.user_id=? AND o.status='paid'").bind(user.id).all()).results});
    }
    const instanceId=path.match(/^\/factory\/mine\/([a-f0-9]{32})$/)?.[1];
    if(instanceId){
      const row=await env.DB.prepare("SELECT i.*,s.template_id FROM factory_instances i JOIN factory_snapshots s USING(order_id,product_id) JOIN orders o ON o.id=i.order_id WHERE i.id=? AND o.user_id=? AND o.status='paid' AND i.active=1").bind(instanceId,user.id).first();
      if(!row)return json({error:'Index indisponível'},404);
      const master=await masterById(env,row.template_id);
      if(method==='GET')return json({master,config:JSON.parse(row.config)});
      if(method==='PUT'){
        const config=JSON.stringify(validateConfig(await body(),{...master,defaults:JSON.parse(row.config)}));
        await env.DB.batch([env.DB.prepare('UPDATE factory_instances SET config=? WHERE id=?').bind(config,instanceId),env.DB.prepare('INSERT INTO factory_history(id,instance_id,config) VALUES(?,?,?)').bind(crypto.randomUUID(),instanceId,config)]);
        return json({ok:true});
      }
    }
    return json({error:'Not found'},404);
  }catch(error){
    if(error instanceof FactoryConfigError)return json({error:error.message},400);
    return json({error:'Operação inválida ou indisponível'},400);
  }
}
