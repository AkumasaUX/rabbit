/* V69.11 - historico de Index, sem expor dados de acesso. */
(()=>{
'use strict';
R.orders=()=>{
 if(!S.u)return R.login();
 const uid=S.u.id;
 setTimeout(async()=>{
  if(S.pg[0]!=='orders'||S.u?.id!==uid)return;
  const host=document.getElementById('rhOrderHistory');if(!host)return;
  try{
   const data=await api('/library/orders');
   if(S.pg[0]!=='orders'||S.u?.id!==uid||document.getElementById('rhOrderHistory')!==host)return;
   const rows=data.orders;if(!Array.isArray(rows))throw Error('Historico indisponivel');
   const groups=new Map();for(const row of rows){if(!groups.has(row.order_id))groups.set(row.order_id,[]);groups.get(row.order_id).push(row);}
   const label={paid:'Pago',pending:'Pendente',expired:'Expirado',cancelled:'Cancelado',failed:'Falhou'};
   const when=v=>{const d=new Date(String(v||'').replace(' ','T')+(/Z$|[+-]\d\d:\d\d$/.test(String(v))?'':'Z'));return isNaN(d)?'':d.toLocaleString('pt-BR');};
   host.innerHTML=[...groups.values()].map(g=>{const o=g[0];return `<div class="cd" style="margin-bottom:14px"><div class="ln"><b>Pedido #${safe(o.order_id)}</b><span>${safe(label[o.status]||o.status)}</span></div><small>${safe(when(o.created_at))}</small>${g.map(i=>`<div class="ln"><span>${safe(i.name)} × ${safe(i.quantity)}</span><b>${f(i.item_total_cents/100)}</b></div>`).join('')}<div class="ln t"><b>Total</b><b>${f(o.total_cents/100)}</b></div>${o.status==='paid'?'<a class="btn s" data-go=lib>Meus Produtos</a>':''}</div>`;}).join('')||'<p>Nenhum pedido registrado.</p>';
  }catch(e){if(document.getElementById('rhOrderHistory')===host)host.textContent='Nao foi possivel carregar o historico. Abra novamente esta pagina.';}
 },0);
 return cl('orders','<h1>Meus Pedidos</h1><p class="sb">Historico de compras de Index, inclusive depois do prazo de download.</p><div id="rhOrderHistory">Carregando...</div>');
};
})();
