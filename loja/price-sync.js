/* V69.10 - Carrinho de arquivos ZIP: precos atuais e botao de compra uniforme. */
(()=>{
'use strict';
const cents=p=>Math.round(Number(p?.p)*100);
const quantity=id=>S.cart.find(c=>c.id===id)?.q??1;
const quote=(ids,rows)=>ids.slice().sort().map(id=>{const q=quantity(id);const entry=[id,cents(rows.find(p=>p.id===id&&p.a))];if(q!==1)entry.push(q);return entry;});
const totalQuote=q=>q.reduce((s,[,v,n=1])=>s+v*n,0);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ids=()=>[...new Set(S.cart.map(c=>c.id))].sort();
const valid=q=>q.length===1&&q.every(([,v,n=1])=>Number.isSafeInteger(v)&&v>0&&n===1);
let refreshPromise;
async function refresh(){
 if(!refreshPromise)refreshPromise=(async()=>{
   const r=await fetch(API+'/catalog/products',{cache:'no-store'});
   if(!r.ok)throw Error('Nao foi possivel atualizar os precos. Tente novamente.');
   const d=await r.json();if(!Array.isArray(d.products))throw Error('Catalogo indisponivel');
   const fresh=d.products.map(product),active=new Set(fresh.map(p=>p.id));
   const next=[...fresh,...S.P.filter(p=>!active.has(p.id)&&S.own.some(o=>o.id===p.id)).map(p=>({...p,a:0}))];
   const changed=!equal(S.P,next);
   S.P=next;
   const oldLength=S.cart.length;S.cart=S.cart.filter(c=>active.has(c.id));
   return {changed,removed:oldLength!==S.cart.length};
 })().finally(()=>{refreshPromise=null;});
 return refreshPromise;
}
const previousKey=()=>pendingKey()+'.previous';
function archive(p){
 if(!p)return;
 const a=JSON.parse(sessionStorage.getItem(previousKey())||'[]');
 if(!a.some(x=>x.key===p.key))a.push(p);
 sessionStorage.setItem(previousKey(),JSON.stringify(a));
}
function matches(p,q){
 if(!p||!equal([...(p.ids||[])].sort(),q.map(x=>x[0])))return false;
 if(p.quote)return equal(p.quote,q)&&(!p.result||p.result.total_cents===totalQuote(q));
 // Uma cobranca antiga de item unico permite comparar seu valor sem adivinhar os precos.
 return q.length===1&&(q[0][2]??1)===1&&p.result?.total_cents===q[0][1]&&!Object.keys(p.customizations||{}).length;
}
function reusable(p,q){
 if(!matches(p,q))return false;
 if(!p.result)return true; // retry com a mesma chave em caso de resposta perdida
 if(p.result.paid)return false;
 const expiry=Date.parse(p.result.expires_at);
 return p.result.status==='pending'&&Number.isFinite(expiry)&&expiry>Date.now();
}
A.qty=(id,d)=>{if(Number(d)<0)A.rm(id);else notice(Error('Uma unidade por compra.'));};
function buyZip(id){
 const item=gp(id);
 if(!item?.a){notice(Error('Produto indisponivel'));return;}
 if(item.factory_enabled){notice(Error('Este modelo ainda esta configurado para entrega hospedada.'));return;}
 S.cart=[{id,q:1}];
 cm();go('cart');
}
A.add=buyZip;
A.buy=buyZip;
if(typeof R!=='undefined'&&typeof R.cart==='function'){
 const oldCart=R.cart;
 R.cart=()=>oldCart().replace(/<span class=qt>[\s\S]*?<\/span>/g,'<span class=qt>1 unidade</span>');
}
A.pay=()=>run(async()=>{
 if(S.cart.length!==1||(S.cart[0]?.q??1)!==1)throw Error('Escolha um produto e uma unidade por compra.');
 if(!S.u){S.next='checkout';return go('login');}
 const user=S.u.id, sessionKey=pendingKey(), before=quote(ids(),S.P);
 const state=await refresh();
 if(S.u?.id!==user||S.pg[0]!=='checkout')return;
 const q=quote(ids(),S.P);
 if(state.removed||!equal(before,q)){
   go(S.cart.length?'checkout':'cart');
   notice(Error('O catalogo mudou. Confira os valores atualizados antes de gerar o Pix.'));return;
 }
 if(!valid(q))throw Error('Selecione produtos com preco valido.');
 if(S.cart.some(c=>gp(c.id)?.factory_enabled))throw Error('Este modelo ainda esta configurado para entrega hospedada.');
 let p=pending();
 if(p&&!reusable(p,q)){
   if(!confirm('Existe uma tentativa de compra anterior. Ela permanece registrada com o valor original. Criar uma nova cobranca pelo valor atual? Nao pague as duas.'))return;
   archive(p);p=null;
 }
 if(!p){p={key:crypto.randomUUID(),ids:q.map(x=>x[0]),quote:q};sessionStorage.setItem(sessionKey,JSON.stringify(p));}
 const total=totalQuote(q);
 if(!p.result){
   try{p.result=await api('/payments/checkout','POST',{product_ids:p.ids,expected_prices:Object.fromEntries(q.map(([id,v])=>[id,v])),quantities:Object.fromEntries(q.map(([id,,n=1])=>[id,n]))},{'Idempotency-Key':p.key});}
   catch(e){if(String(e.message).startsWith('PRICE_CHANGED')){await refresh();if(S.u?.id===user)go(S.cart.length?'checkout':'cart');throw Error('Preco atualizado. Revise o carrinho e clique novamente para pagar.');}throw e;}
   sessionStorage.setItem(sessionKey,JSON.stringify(p));
 }
 if(S.u?.id!==user||S.pg[0]!=='checkout')return;
 if(p.result.total_cents!==total)throw Error('Valor divergente. Nao pague esta cobranca; revise o pedido.');
 go('pending');
});
// Atualiza o catalogo quando o comprador volta para a aba. Nao interrompe a tela Pix.
const refreshVisible=()=>{if(document.hidden||!['home','product','cat','cart','checkout','launch','launches'].includes(S.pg[0]))return;const page=S.pg.join();refresh().then(s=>{if(S.pg.join()===page&&(s.changed||s.removed)){if(S.pg[0]==='product'&&!gp(S.pg[1])?.a)go('home');else render();}}).catch(()=>{});};
window.addEventListener('focus',refreshVisible);
document.addEventListener('visibilitychange',refreshVisible);
})();
