// V6.9.0 - Loja: Estoque de Contas (TikTok, Instagram, X...). Modulo isolado, no mesmo estilo de factory.js/premium.js:
// adiciona "Contas" no menu, a compra (1 a 100 contas, PIX) e "Minhas Contas" no perfil. Nao altera o carrinho nem o checkout dos produtos.
(()=>{
// V69.17B: formatacao de registros autorizados definida na secao Minhas Contas.
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const PKEY=()=>'rabbit.stock.pending.'+(S.u?.id||'guest');
 const getP=()=>{try{return JSON.parse(sessionStorage.getItem(PKEY())||'null')}catch{return null}};
 const setP=v=>{try{v?sessionStorage.setItem(PKEY(),JSON.stringify(v)):sessionStorage.removeItem(PKEY())}catch{}};
 const expiryMs=r=>{const t=String(r?.expires_at||'').trim();return Date.parse(t.includes('T')?t:t.replace(' ','T')+'Z')};
 const payable=r=>r?.status==='pending'&&!r.paid&&Number.isFinite(expiryMs(r))&&expiryMs(r)>Date.now();
 // V69.47: aviso profissional de reposicao (produto sem estoque ou marcado como Em reposicao no ADM).
 {const st=document.createElement('style');st.textContent=".rh-off{position:relative}.rh-off::before{content:'EM REPOSIÇÃO';position:absolute;top:12px;left:12px;z-index:3;padding:4px 12px;border-radius:999px;background:#78350f;color:#fde68a;font-size:11px;font-weight:800;letter-spacing:.06em}.rh-off img{filter:grayscale(.5) brightness(.75)}.rh-restock{border:1px solid #92400e;background:rgba(120,53,15,.25);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:2px;font-size:13px;color:#fde68a}.rh-restock span{color:var(--mut)}";document.head.append(st);}
 let buying=false;
 let offers=[],offersAt=0,offersBusy=false,offersLoaded=false,offersError='',plat='',platList=[];
 let orders=[],ordersAt=0,ordersBusy=false,ordersLoaded=false,ordersCursor=null,ordersNext=null,ordersError="",ordersUser=null,ordersGeneration=0;

 nav.push(['stock','Contas']);
 CI.splice(Math.max(0,CI.findIndex(i=>i[0]==='lib'))+1,0,['stockMine','Minhas Contas','box']);

 const httpsImg=u=>{try{const x=new URL(u);return x.protocol==='https:'?safe(x.href):''}catch{return ''}};
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 const when=d=>{const t=new Date(String(d).includes('T')?d:String(d).replace(' ','T')+'Z');return isNaN(t)?'':t.toLocaleString('pt-BR')};
 const copy=async text=>{try{await navigator.clipboard.writeText(text);toast('Copiado!')}catch{const t=document.createElement('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';document.body.append(t);t.select();try{document.execCommand('copy');toast('Copiado!')}catch{toast('Não foi possível copiar. Selecione e copie manualmente.')}t.remove()}};

 async function loadOffers(force){
  if(offersBusy||(!force&&offersLoaded&&Date.now()-offersAt<8000))return;
  offersBusy=true;
  try{const r=await fetch(API+'/stock/offers',{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(!Array.isArray(d.offers))throw Error('Resposta inesperada');offers=d.offers;offersError=''}catch(e){offers=[];offersError=String(e.message||e)}
  finally{offersBusy=false;offersLoaded=true;offersAt=Date.now();if(S.pg[0]==='stock')render();if(S.pg[0]==='home')paintHome()}
 }
 async function loadOrders(force,cursor=ordersCursor){
  const user=S.u?.id;if(!user)return;
  if(ordersUser!==user){orders=[];ordersAt=0;ordersBusy=false;ordersLoaded=false;ordersCursor=null;ordersNext=null;ordersError='';ordersUser=user;ordersGeneration++;cursor=null;}
  if(ordersBusy||(!force&&ordersLoaded&&Date.now()-ordersAt<5000))return;
  ordersBusy=true;const generation=++ordersGeneration;
  try{
   const data=await api('/stock/mine'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
   if(S.u?.id!==user||generation!==ordersGeneration)return;
   if(!Array.isArray(data.orders))throw Error('Resposta inválida');
   orders=data.orders;ordersCursor=cursor;ordersNext=data.next_cursor||null;ordersError='';
  }catch(e){if(S.u?.id===user&&generation===ordersGeneration)ordersError='Não foi possível carregar o histórico. Tente novamente.';}
  finally{if(S.u?.id===user&&generation===ordersGeneration){ordersBusy=false;ordersLoaded=true;ordersAt=Date.now();if(S.pg[0]==='stockMine')render();}}
 }
 A.stockHistoryNext=()=>{if(ordersNext)loadOrders(true,ordersNext)};
 A.stockHistoryLatest=()=>loadOrders(true,null);
 A.stockHistoryRetry=()=>loadOrders(true,ordersCursor);
 // Busca em Minhas Contas: só mostra/oculta cartões já renderizados (sem nova chamada à API nem perda de foco).
 document.addEventListener('input',e=>{
  if(e.target?.id!=='stkSearch')return;
  const q=e.target.value.trim().toLowerCase();let shown=0;
  document.querySelectorAll('[data-stkq]').forEach(el=>{const hit=!q||el.dataset.stkq.includes(q);el.style.display=hit?'':'none';if(hit)shown++;});
  const none=document.getElementById('stkNone');if(none)none.style.display=shown?'none':'';
 });

 // ---------- Vitrine ----------
 const card=o=>{
  const img=httpsImg(o.image_url),max=Math.max(1,o.max_per_order);
  return `<div class="cd${o.available>0?'':' rh-off'}" style="display:flex;flex-direction:column;gap:8px">${img?`<img src="${img}" alt="" style="width:100%;height:140px;object-fit:cover;border-radius:10px">`:''}`
  +`<span class="tg k" style="position:static;align-self:flex-start">${safe(o.platform)}</span><h3>${safe(o.name)}</h3>`
  +(o.description?`<p style="color:var(--mut);white-space:pre-line">${safe(o.description)}</p>`:'')
  +`<div class=big2>${f(o.price_cents/100)} <small style="font-size:13px;color:var(--mut)">por conta</small></div>`
  +(o.available>0?`<small style="color:var(--mut)">${o.available} em estoque</small><button class="btn w" data-a=stockBuy:${safe(o.id)}>${I('cart')}Comprar agora</button>`
   :`<div class=rh-restock role=status><b>Estoque em reposição</b><span>${o.restocking?'Estamos preparando novas unidades. Volte em breve — agradecemos a paciência.':'Esgotado no momento. Estamos repondo o estoque; volte em breve.'}</span></div><button class="btn w" disabled>Em reposição</button>`)+`</div>`;
 };
 window.stockTotal=id=>{const o=offers.find(x=>x.id===id),el=document.getElementById('sq_'+id),out=document.getElementById('st_'+id);if(!o||!el||!out)return;out.textContent=f(o.price_cents*clamp(parseInt(el.value,10)||1,1,Math.max(1,o.max_per_order))/100)};

 R.stock=()=>{
  loadOffers();
  platList=[...new Set(offers.map(o=>o.platform))];
  const cur=platList.includes(plat)?plat:'',list=offers.filter(o=>!cur||o.platform===cur);
  return shell(`<section class=sec><h2><span>Contas</span></h2><p class=sb style="color:var(--mut)">Escolha a plataforma. Uma unidade por pedido. Após o pagamento via PIX, as contas aparecem em <b>Minhas Contas</b> no seu perfil.</p>`
   +(platList.length>1?`<div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0"><button class="btn ${cur?'o':''} s" data-a=stockPlat:-1>Todas</button>${platList.map((p,i)=>`<button class="btn ${p===cur?'':'o'} s" data-a=stockPlat:${i}>${safe(p)}</button>`).join('')}</div>`:'')
   +`<div class=gr>${list.map(card).join('')||`<p style="color:var(--mut)">${offersError?'Falha ao consultar a API: '+safe(offersError)+' <button class="btn o s" data-a=stockRefresh>Tentar novamente</button>':offersLoaded?'Nenhuma conta disponível no momento.':'Carregando…'}</p>`}</div></section>`);
 };
 A.stockPlat=i=>{plat=platList[+i]??'';render()};

 // V69.2: public metadata only; never load private inventory records here.
 const homeStatus=()=>offersError?`<div class=cd role=alert>Não foi possível consultar o estoque. ${safe(offersError)} <button class="btn o s" data-a=stockRefresh>Tentar novamente</button></div>`:!offersLoaded?'<p role=status>Consultando estoque…</p>':!offers.length?'<p>Nenhum catálogo ativo no momento.</p>':`<div class="gr f4">${offers.map(o=>{const image=httpsImg(o.image_url);return `<article class="pc${o.available>0?'':' rh-off'}" style="cursor:default">${image?`<img src="${image}" alt="" loading=lazy>`:`<div style="aspect-ratio:1.74;display:grid;place-items:center;background:linear-gradient(145deg,#211438,#0a0810);font-size:20px;color:var(--n)">${safe(o.platform)}</div>`}<h3>${safe(o.name)}</h3><p>${safe(o.platform)} · ${o.available>0?safe(o.available)+' disponível(is)':'Estoque em reposição'}</p><div class=pr>${f(o.price_cents/100)}</div><div class=ac><button class="btn o s" data-go=stock>${o.available>0?'Comprar agora':'Ver detalhes'}</button></div></article>`}).join('')}</div>`;
 function paintHome(){const el=document.getElementById('rhPublicStock');if(el)el.innerHTML=homeStatus()}
 const oldHome=R.home;
 R.home=(...args)=>{loadOffers();const html=oldHome(...args),section=`<section class=sec data-rh-home-section="stock"><h2><span>Estoque de <em>Contas</em></span><a data-go=stock>Ver todos →</a></h2><div id=rhPublicStock>${homeStatus()}</div></section>`;const mark='<div class=st>';return html.includes(mark)?html.replace(mark,section+mark):html.replace('</header>','</header>'+section)};
 A.stockRefresh=()=>loadOffers(true);
 // ---------- Compra ----------
 A.stockBuy=id=>run(async()=>{
  if(buying)return;buying=true;
  try{
   const shown=offers.find(x=>x.id===id);if(!shown)return;
   const q=1;
   if(!S.u){S.next='stock';return go('login')}
   const user=S.u.id;
   const response=await fetch(API+'/stock/offers',{cache:'no-store'});
   if(!response.ok)throw Error('Nao foi possivel conferir o preco atual.');
   const data=await response.json();if(!Array.isArray(data.offers))throw Error('Catalogo indisponivel.');
   if(S.u?.id!==user||S.pg[0]!=='stock')return;
   const o=data.offers.find(x=>x.id===id);offers=data.offers;offersAt=Date.now();
   if(!o||!Number.isInteger(q)||q<1||q>Math.max(1,o.max_per_order))throw Error('Confira a disponibilidade e quantidade.');
   if(o.price_cents!==shown.price_cents){render();throw Error('Preco atualizado. Confira o novo valor antes de comprar.');}
   const total=o.price_cents*q;if(!Number.isSafeInteger(total)||total<=0)throw Error('Preco invalido.');
   let p=getP();
   if(p?.result){
    const old=p.result;
    if(p.offer_id===id&&p.quantity===q&&old.total_cents===total&&payable(old))return go('stockPay');
    // Consultar o provedor antes de abandonar uma tentativa existente.
    const status=await api('/payments/status/'+encodeURIComponent(old.order_id));
    if(S.u?.id!==user||S.pg[0]!=='stock')return;
    if(status.paid||status.status==='paid'){setP(null);ordersAt=0;ordersCursor=null;return go('stockMine');}
    if(!['pending','expired','cancelled','canceled','failed','rejected'].includes(status.status))throw Error('Status anterior nao confirmado. Consulte o suporte.');
    if(!confirm('Existe um pedido anterior. Nao pague duas cobrancas. Criar uma nova pelo valor atual?'))return;
    p=null;setP(null);
   }
   // Uma tentativa sem resposta pode ter sido recebida pelo servidor. Nao trocar a chave automaticamente.
   if(p&&(p.offer_id!==id||p.quantity!==q||(p.total_cents!=null&&p.total_cents!==total)))throw Error('Existe uma tentativa sem confirmacao. Consulte o pedido anterior antes de iniciar outro.');
   if(!p)p={key:crypto.randomUUID(),offer_id:id,quantity:q,total_cents:total};
   setP(p);
   p.result=await api('/stock/checkout','POST',{offer_id:id,quantity:q},{'Idempotency-Key':p.key});
   if(S.u?.id!==user)return;
   setP(p);
   if(p.result.paid){setP(null);ordersAt=0;ordersCursor=null;return go('stockMine')}
   if(p.result.total_cents!==total){go('stockPay');throw Error('Valor divergente. Nao pague; consulte o pedido.');}
   go('stockPay');
  }finally{buying=false;}
 });

 R.stockPay=()=>{
  if(!S.u)return R.login();
  const p=getP(),r=p?.result;if(!r)return R.stock();
  if(!payable(r)||(p.total_cents!=null&&p.total_cents!==r.total_cents))return shell(`<div class=ct><div class="cd ctr"><h2>Pagamento indisponível</h2><p>Pix vencido ou valor divergente. Não pague este código. Consulte o status do pedido antes de iniciar outra compra.</p><button class="btn o w" data-a=stockCheck>Verificar pagamento</button><p id=stkStatus></p><p><a data-go=stock>Voltar para Contas</a></p></div></div>`);
  const qr=/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(r.qr_code||'')?r.qr_code:'',ex=new Date(r.expires_at),exs=isNaN(ex)?safe(r.expires_at):ex.toLocaleString('pt-BR');
  return shell(`<div class=ct><div class="cd ctr"><h2>Aguardando pagamento</h2><p>${safe(r.quantity)}× ${safe(r.offer_name)} <small>(${safe(r.platform)})</small></p><div class=big2>${f(r.total_cents/100)}</div>${qr?`<img width=240 src="${qr}" alt="QR Code Pix">`:''}<textarea class=inp id=stkPix readonly>${safe(r.pix_code)}</textarea><button class="btn w" data-a=stockCopyPix>${I('dl')}Copiar Pix</button><p style="margin:10px 0;color:var(--mut)">Validade: ${exs}</p><button class="btn o w" data-a=stockCheck>Verificar pagamento</button><p id=stkStatus style="margin-top:10px">Aguardando confirmação</p><p style="color:var(--mut);font-size:13px">As contas ficam reservadas para você enquanto o PIX estiver aberto. Assim que o pagamento for confirmado, elas aparecem em Minhas Contas.</p><p style="margin-top:14px"><a data-go=stock style="color:var(--n)">← Voltar para Contas</a></p></div></div>`);
 };
 A.stockCopyPix=()=>{const p=getP();if(!payable(p?.result)||(p.total_cents!=null&&p.total_cents!==p.result.total_cents)){render();return;}const text=document.getElementById('stkPix')?.value;if(text)copy(text);};
 async function check(quiet){
  if(!S.u||S.pg[0]!=='stockPay')return;
  const p=getP();if(!p?.result)return;
  try{
   const r=await api('/payments/status/'+encodeURIComponent(p.result.order_id));
   if(S.pg[0]!=='stockPay')return;
   if(r.paid===true&&r.status==='paid'){setP(null);ordersAt=0;ordersCursor=null;toast('Pagamento confirmado!');go('stockMine')}
   else{const el=document.getElementById('stkStatus');if(el)el.textContent='Status: '+r.status}
  }catch(e){if(!quiet)throw e}
 }
 A.stockCheck=()=>run(()=>check(false));
 setInterval(()=>{if(S.pg[0]==='stockPay'&&S.u){if(!payable(getP()?.result)&&document.getElementById('stkPix'))render();check(true)}},10000);

 // ---------- Minhas Contas ----------

function parseDeliveredInput(text,mode='auto'){
  const rows=String(text??'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n');
  if(!rows.some(x=>x.trim()))return {records:[],mode:mode==='auto'?'blocos':mode,duplicates:0,total:0};
  if(mode==='auto'){const content=rows.map(x=>x.trim()).filter(x=>x&&!/^\d+[.)]$/.test(x));const pipes=content.filter(x=>x.includes('|')).length;if(pipes&&pipes!==content.length)throw Error('Formato misto.');mode=pipes?'linhas':'blocos';}
  if(String(text).length>2000000)throw Error('Texto muito grande (limite de 2 MB).');
  if(!['blocos','linhas'].includes(mode))throw Error('Modo inválido.');
  const numbered=rows.some(x=>/^\s*\d+[.)]\s*$/.test(x));
  const groups=[];let current=[],started=false;
  const flush=()=>{if(current.length){groups.push(current);current=[]}};
  if(mode==='linhas'){
   for(const raw of rows){const line=raw.trim();if(!line)continue;groups.push(line.split(/\s*\|\s*/));}
  }else{
  for(const raw of rows){
   const line=raw.trim();
   if(/^\d+[.)]$/.test(line)){
    if(started&&!current.length)throw Error('Bloco numerado vazio.');
    flush();started=true;continue;
   }
   if(!line){if(!numbered)flush();continue}
   if(numbered&&!started)throw Error('Comece cada bloco numerado com um número em linha separada.');
   current.push(line);
  }
  if(numbered&&started&&!current.length)throw Error('Bloco numerado vazio.');flush();
  }
  if(groups.length>2000)throw Error('Limite de 2000 blocos por arquivo.');
  const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const labels={identificador:'Identificador',informacoes:'Informações',descricao:'Descrição',instrucoes:'Instruções',referencia:'Referência',ano:'Ano',idioma:'Idioma',versao:'Versão',categoria:'Categoria',validade:'Validade'};
  const ordered=Object.keys(labels),seen=new Map(),records=[];let duplicates=0;
  const sensitive=/\b(?:senha|senhas|password|passwd|passphrase|passcode|cookie|cookies|token|tokens|secret|segredo|login|logins|usuario|username|credencial|credenciais|e-?mail|otp|2fa|mfa|api[_ -]?key|chave\s+privada|recovery\s+code|pwd|bearer|sessionid|sessao)\b/i;
  for(let i=0;i<groups.length;i++){
   const prefix='Bloco '+(i+1)+': ';
   const fields={};
   for(const line of groups[i]){
    const m=/^([^:]+):\s*(.+)$/.exec(line);
    if(!m)throw Error(prefix+'use Campo: valor em cada linha.');
    const k=normalize(m[1].trim()),v=m[2].trim().normalize('NFC');
    if(!Object.hasOwn(labels,k))throw Error(prefix+'campo não autorizado. Use apenas os campos descritivos autorizados.');
    if(Object.hasOwn(fields,k))throw Error(prefix+'campo repetido.');
    if(!v||v.length>1500||/[|<>\x00-\x1f\x7f]/.test(v)||sensitive.test(normalize(v))||/@/.test(v)||/\b(?:https?:\/\/|www\.)/i.test(v))throw Error(prefix+'informe somente metadados e instruções públicas, sem dados de acesso, links, segredos ou HTML.');
    if(k==='ano'&&!/^(?:19|20)\d{2}$/.test(v))throw Error(prefix+'Ano inválido.');
    if(k==='idioma'&&!['Português','Inglês','Espanhol','Francês','Italiano','Alemão'].includes(v))throw Error(prefix+'Idioma não reconhecido.');
    if(k==='versao'&&!/^\d{1,2}(?:\.\d{1,2}){1,2}$/.test(v))throw Error(prefix+'Versão inválida. Exemplo: 1.2.0.');
    if(k==='validade'&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v))throw Error(prefix+'Validade inválida. Use AAAA-MM-DD.');
    if(k==='categoria'&&!['Template','Produto digital','Documento','Design','Material didático'].includes(v))throw Error(prefix+'Categoria não reconhecida.');
    fields[k]=v;
   }
   if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(fields.identificador??''))throw Error(prefix+'Identificador obrigatório (até 80 letras, números, pontos, hífens ou sublinhados).');
   if(Object.keys(fields).length<2)throw Error(prefix+'adicione pelo menos um campo de informações ou instruções.');
   fields.identificador=fields.identificador.toUpperCase();
   const data=['identificador',...Object.keys(fields).filter(k=>k!=='identificador')].map(k=>labels[k]+': '+fields[k]).join(' | ');
   if(data.length>2000)throw Error(prefix+'registro excede 2000 caracteres.');
   if(seen.has(fields.identificador)){
    if(seen.get(fields.identificador)!==data)throw Error(prefix+'identificador repetido com informações diferentes.');
    duplicates++;continue;
   }
   seen.set(fields.identificador,data);records.push(data);
  }
  return {records,mode,duplicates,total:groups.length};
 }

 function deliveryFields(data){
  try{
   const raw=String(data??'');
   if(raw.includes('\n')||raw.includes('\r'))return [];
   const parsed=parseDeliveredInput(raw,'linhas');
   if(parsed.records.length!==1)return [];
   return parsed.records[0].split(' | ').map(line=>{const i=line.indexOf(':');return {label:line.slice(0,i),value:line.slice(i+1).trim()}});
  }catch{return accountFields(data)}
 }
 const ACCOUNT_LABELS=['Usuário','Senha','E-mail','Senha E-mail'];
 function accountFields(data){
  const raw=String(data??'');
  if(!raw||/[\r\n]/.test(raw))return [];
  const fields=[];
  for(const seg of raw.split(' | ')){
   const i=seg.indexOf(':'),label=seg.slice(0,i),value=seg.slice(i+1).trim();
   if(i<1||!ACCOUNT_LABELS.includes(label)||!value||fields.some(f=>f.label===label))return [];
   fields.push({label,value});
  }
  const has=l=>fields.some(f=>f.label===l);
  return (has('Usuário')||has('E-mail'))&&has('Senha')?fields:[];
 }
 const isAccount=fields=>fields.length&&fields.every(f=>ACCOUNT_LABELS.includes(f.label));
 const deliveryText=fields=>fields.map(x=>x.label+': '+x.value).join(' | ');
 const paidOrder=o=>o?.status==='paid'&&Array.isArray(o.accounts);
 function deliveredRecords(o){return paidOrder(o)?o.accounts.map(a=>deliveryFields(a.data)).filter(a=>a.length):[];}
 // Ativo/Expirado: a data (AAAA-MM-DD) é comparada com o dia atual em UTC, o mesmo critério do servidor.
 const expiryBadge=(fields,state)=>{
  const v=fields.find(x=>x.label==='Validade')?.value;
  if(!v)return '<span class="bg2" style="color:var(--mut)">Sem validade</span>';
  const expired=state?state==='expired':v<new Date().toISOString().slice(0,10);
  return expired?'<span class="bg2" style="color:#f87171">Expirado · '+safe(v)+'</span>':'<span class="bg2 ok" style="color:var(--ok)">Ativo · até '+safe(v)+'</span>';
 };
 function deliveryCard(a,i,id){
  if(a.kind==='pdf'&&a.filename)return `<div style="padding:12px;border:1px solid var(--border);border-radius:8px;margin:8px 0"><b>Unidade ${i+1} · ${safe(a.filename)}</b><p>PDF original</p><button class="btn o s" data-a="stockPdf:${safe(id)}:${safe(a.id)}">${I('dl')}Baixar PDF</button></div>`;
  const fields=deliveryFields(a.data);
  if(!fields.length)return `<div style="padding:12px;border:1px solid var(--border);border-radius:8px;margin:8px 0"><b>Unidade ${i+1}</b><p>Registro não compatível com a entrega autorizada. Fale com o suporte.</p></div>`;
  if(isAccount(fields))return `<div style="padding:12px;border:1px solid var(--border);border-radius:8px;margin:8px 0"><b>Conta ${i+1}</b>`
   +fields.map((x,j)=>`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0"><span style="min-width:110px;color:var(--mut)">${safe(x.label)}</span><code style="overflow-wrap:anywhere">${safe(x.value)}</code><button class="btn o s" data-a="stockCopyField:${safe(id)}:${i}:${j}">Copiar</button></div>`).join('')
   +`<button class="btn o s" data-a="stockCopy:${safe(id)}:${i}">Copiar tudo</button> <button class="btn o s" data-a="stockPdf:${safe(id)}:${safe(a.id)}">${I('dl')}Baixar PDF</button></div>`;
  return `<div style="padding:12px;border:1px solid var(--border);border-radius:8px;margin:8px 0"><b>Unidade ${i+1}</b> ${expiryBadge(fields,a.state)}<div style="overflow-x:auto;margin:8px 0"><code style="display:block;white-space:pre;overflow-wrap:normal">${safe(deliveryText(fields))}</code></div><button class="btn o s" data-a="stockCopy:${safe(id)}:${i}">Copiar linha completa</button> <button class="btn o s" data-a="stockPdf:${safe(id)}:${safe(a.id)}">${I('dl')}Baixar PDF</button></div>`;
 }

 const searchKey=o=>[o.offer_name,o.platform,o.order_id,...(o.accounts||[]).map(a=>a.kind==='pdf'?a.filename:deliveryFields(a.data).filter(x=>x.label==='Identificador').map(x=>x.value).join(' '))].join(' ').toLowerCase();
 const orderCard=o=>`<div data-stkq="${safe(searchKey(o))}">${orderCardInner(o)}</div>`;
 const orderCardInner=o=>{
  const head=`<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:flex-start"><div><b>${safe(o.quantity)}× ${safe(o.offer_name)}</b> <span class="tg k" style="position:static">${safe(o.platform)}</span><br><small style="color:var(--mut)">Pedido ${safe(o.order_id.slice(0,8))} · ${safe(when(o.created_at))} · ${f(o.total_cents/100)}</small></div>`;
  if(o.status!=='paid'){
   const pend=getP()?.result?.order_id===o.order_id;
   return `<div class=cd style="margin-bottom:16px">${head}<span class="bg2 wt">Aguardando pagamento</span></div>${pend?`<p style="margin-top:12px"><a class="btn s" data-go=stockPay>Retomar pagamento</a></p>`:`<p style="margin-top:12px;color:var(--mut);font-size:13px">Pedido sem pagamento confirmado. Se você já pagou, aguarde alguns instantes e atualize a página.</p>`}</div>`;
  }
  const missing=o.quantity-o.delivered;
  const rows=o.accounts.map((a,i)=>deliveryCard(a,i,o.order_id)).join('');
  const valid=deliveredRecords(o).length;
  return `<div class=cd style="margin-bottom:16px">${head}<span class="bg2 ok" style="color:var(--ok)">${I('ok')}Pago</span></div>`
   +(missing>0?`<p style="margin-top:12px;color:#fbbf24">Entregues ${o.delivered} de ${o.quantity}. As ${missing} restantes estão sendo repostas; elas aparecem aqui automaticamente. Se demorar, fale com o suporte informando o pedido ${safe(o.order_id.slice(0,8))}.</p>`:'')
   +(o.accounts.length?`<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">${valid?`<button class="btn g s" data-a="stockCopyAll:${safe(o.order_id)}">Copiar entregáveis</button><button class="btn o s" data-a="stockDl:${safe(o.order_id)}">${I('dl')}Baixar .txt</button>`:''}</div>${rows}`:'')
   +`</div>`;
 };
 R.stockMine=()=>{
  if(!S.u){S.next='stockMine';return R.login()}
  loadOrders();
  const pend=getP()?.result;
  const hasPendingCard=orders.some(o=>o.order_id===pend?.order_id);
  return cl('stockMine',`<h1>Minhas Contas</h1><p class=sb>Contas compradas e prontas para usar. Guarde os acessos em local seguro.</p>`
   +(pend&&!hasPendingCard?`<div class=cd style="margin-bottom:16px"><b>Pagamento pendente</b><p style="color:var(--mut)">${safe(pend.quantity)}× ${safe(pend.offer_name)} · ${f(pend.total_cents/100)}</p><a class="btn s" data-go=stockPay>Retomar pagamento</a></div>`:'')
   +(orders.length?`<input class=inp id=stkSearch type=search placeholder="Buscar por produto, pedido ou identificador" aria-label="Buscar nas minhas compras" autocomplete=off style="margin:0 0 16px;max-width:420px"><p id=stkNone style="display:none;color:var(--mut)">Nada encontrado.</p>`:'')
   +(orders.map(orderCard).join('')||`<p style="color:var(--mut)">${ordersLoaded?'Você ainda não comprou contas.':'Carregando…'}</p>`)
   +(ordersError?`<p role=alert>${safe(ordersError)} <button class="btn o s" data-a=stockHistoryRetry>Tentar novamente</button></p>`:'')
   +`<div style="display:flex;gap:8px;flex-wrap:wrap;margin:16px 0">${ordersCursor?'<button class="btn o s" data-a=stockHistoryLatest>Voltar aos mais recentes</button>':''}${ordersNext?'<button class="btn o s" data-a=stockHistoryNext>Pedidos anteriores</button>':''}</div>`
   +`<p style="margin-top:20px"><a class=btn data-go=stock>Comprar mais contas</a></p>`);
 };
 const mineOrder=id=>orders.find(o=>o.order_id===id);
 A.stockCopyField=(id,i,j)=>{const o=mineOrder(id);if(!paidOrder(o))return;const a=o.accounts[+i];const field=a&&deliveryFields(a.data)[+j];if(field)copy(field.value)};
 A.stockCopy=(id,i)=>{const o=mineOrder(id);if(!paidOrder(o))return;const a=o.accounts[+i],fields=a&&deliveryFields(a.data);if(fields?.length)copy(deliveryText(fields))};
 A.stockCopyAll=id=>{const records=deliveredRecords(mineOrder(id));if(records.length)copy(records.map(deliveryText).join('\n'))};
 A.stockPdf=(id,itemId)=>run(async()=>{
  const order=mineOrder(id);if(!paidOrder(order)||!order.accounts.some(a=>a.id===itemId&&(a.kind==='pdf'||deliveryFields(a.data).length)))throw Error('Unidade indisponível.');
  const r=await fetch(API+'/stock/mine/'+encodeURIComponent(id)+'/pdf/'+encodeURIComponent(itemId),{headers:{Authorization:'Bearer '+token},cache:'no-store'});
  if(!r.ok||!r.headers.get('Content-Type')?.startsWith('application/pdf'))throw Error('PDF indisponível.');
  const u=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=u;a.download=order.accounts.find(x=>x.id===itemId)?.filename||'material-'+itemId+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);
 });
 A.stockDl=id=>run(async()=>{
  const records=deliveredRecords(mineOrder(id));if(!records.length)throw Error('Nenhum registro autorizado disponível.');
  const u=URL.createObjectURL(new Blob([records.map(deliveryText).join('\r\n').replace(/(?<!\r)\n/g,'\r\n')],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=u;a.download='entregaveis-'+id.slice(0,8)+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);
 });

 const logout=A.logout;
 A.logout=()=>{orders=[];ordersAt=0;ordersLoaded=false;ordersBusy=false;ordersCursor=null;ordersNext=null;ordersError='';ordersUser=null;ordersGeneration++;logout()};
})();
