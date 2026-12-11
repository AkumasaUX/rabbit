// V69.28 - Central de Estoque (substitui a interface V6.9.x). Logica pura abaixo preservada da V69.26.
// V6.9.16 (sobre V6.9.15B) - importacao: modo automatico, campos descritivos extras, Identificador opcional, envio em lotes testado.
// V6.9.0 - Admin: Estoque de Contas (catalogos por plataforma, importacao em massa, estoque e pedidos).
// Modulo isolado: so adiciona um botao no menu e usa as rotas /admin/stock/*. Nao altera nenhuma outra tela.
(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// >>> LOGICA PURA (sem DOM) - coberta por test.cjs
 const IMPORT_CHUNK=100;
 const MAX_FIELDS=12;
 const FIELD_LABELS={identificador:'Identificador',informacoes:'Informações',descricao:'Descrição',instrucoes:'Instruções',referencia:'Referência'};
 const FIELD_ALIASES={id:'identificador',identificacao:'identificador',informacao:'informacoes'};
 const BODY_ORDER=['informacoes','descricao','instrucoes','referencia'];
 // Nomes de campo que indicam dados de autenticacao/acesso. Continuam proibidos em qualquer campo.
 const SENSITIVE_LABEL=/\b(?:login|logins|usuario|username|user|senha|senhas|password|passwd|pass|pwd|passphrase|passcode|email|e-mail|mail|cookie|cookies|token|tokens|secret|segredo|credencial|credenciais|otp|2fa|mfa|api[_ -]?key|chave|key|session|sessionid|sessao|auth|bearer|recovery|backup[_ -]?code|verificacao|verification|acesso)\b/;
 const SENSITIVE_VALUE=/\b(?:senha|senhas|password|passwd|passphrase|cookie|cookies|token|tokens|secret|segredo|login|logins|credencial|credenciais|e-?mail|otp|2fa|mfa|api[_ -]?key|chave\s+privada|recovery\s+code|pwd|bearer|sessionid|sessao)\b/i;
 const stripAccents=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const normalizeKey=s=>stripAccents(s).toLowerCase().replace(/[_\s]+/g,' ').trim();
 // Hash deterministico (FNV-1a 64 bits) usado so para gerar Identificador automatico quando o registro nao traz um.
 function stableHash(s){let h=0xcbf29ce484222325n;const p=0x100000001b3n,m=0xffffffffffffffffn;for(let i=0;i<s.length;i++){h^=BigInt(s.charCodeAt(i));h=(h*p)&m}return h.toString(16).padStart(16,'0')}
function authorizedBlockLines(data) {
  const value = String(data ?? "");
  const parts = value.split(" | ");
  if (parts.length < 2 || parts.filter(s => /^identificador\s*:/i.test(s)).length !== 1) return null;
  if (!parts.every(s => /^[^:|]{1,40}:\s*\S/.test(s))) return null;
  if (parts.some(s => SENSITIVE_LABEL.test(normalizeKey(s.slice(0, s.indexOf(":")))))) return null;
  if (/(?:\b(?:login|usu[aá]rio|senha|password|email|e-mail|cookie|token|passcode|otp|c[oó]digo de verifica[cç][aã]o)\s*:)|[\r\n]/i.test(value)) return null;
  return parts;
}
function formatAuthorizedBlock(data, newline = "\n") {
  const parts = authorizedBlockLines(data) || (/^(?:Usuário|E-mail|Senha):/.test(String(data ?? "")) ? String(data).split(" | ") : null);
  return parts ? parts.join(newline) : String(data ?? "");
}
function formatAuthorizedList(records, newline = "\n") {
  return records.map((data, i) => {
    const before = i && (authorizedBlockLines(data) || authorizedBlockLines(records[i-1])) ? newline + newline : i ? newline : "";
    return before + formatAuthorizedBlock(data, newline);
  }).join("");
}
 function parseStockInput(text,mode='auto'){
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
  const labels={identificador:'Identificador',informacoes:'Informações',descricao:'Descrição',instrucoes:'Instruções',referencia:'Referência',ano:'Ano',idioma:'Idioma',versao:'Versão',categoria:'Categoria'};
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

 // Parser de contas: reconhece campos de acesso e agrupa automaticamente
 const CONTA_FIELDS=[
  {re:/^senha\s+(?:do?\s+)?e-?mail$/i,key:'senha_email',label:'Senha E-mail'},
  {re:/^e-?mail$/i,key:'email',label:'E-mail'},
  {re:/^usu[aá]rio$/i,key:'usuario',label:'Usuário'},
  {re:/^user(?:name)?$/i,key:'usuario',label:'Usuário'},
  {re:/^login$/i,key:'usuario',label:'Usuário'},
  {re:/^senha$/i,key:'senha',label:'Senha'},
  {re:/^password$/i,key:'senha',label:'Senha'},
  {re:/^pass(?:wd)?$/i,key:'senha',label:'Senha'},
 ];
 function matchContaField(label){
  const norm=stripAccents(label).trim();
  for(const f of CONTA_FIELDS){if(f.re.test(norm))return f}
  return null;
 }
 function parseContasInput(text){
  const lines=String(text??'').replace(/^﻿/,'').replace(/\r\n?/g,'\n').split('\n');
  const contas=[];let current={},hasFields=false;
  const flush=()=>{if(hasFields&&(current.email||current.usuario)&&current.senha){contas.push(current)}current={};hasFields=false};
  for(const raw of lines){
   const line=raw.trim();
   if(!line){flush();continue}
   const m=/^([^:]+):\s*(.+)$/.exec(line);
   if(!m)continue;
   const field=matchContaField(m[1]);
   if(!field)continue;
   const value=m[2].trim();
   if(current[field.key]!==undefined)flush();
   current[field.key]=value;hasFields=true;
  }
  flush();
  return contas;
 }
 function isContaText(text){
  const lines=String(text??'').replace(/\r\n?/g,'\n').split('\n');
  let n=0;for(const raw of lines){const m=/^([^:]+):\s*(.+)$/.exec(raw.trim());if(m&&matchContaField(m[1]))n++}
  return n>=2;
 }
 function previewContas(contas){
  if(!contas.length)return 'Nenhuma conta identificada.';
  return contas.slice(0,20).map((c,i)=>{
   const p=[];
   if(c.usuario)p.push('Usuário: '+c.usuario);
   if(c.email)p.push('E-mail: '+c.email);
   if(c.senha)p.push('Senha: '+c.senha);
   if(c.senha_email)p.push('Senha E-mail: '+c.senha_email);
   return 'Conta '+(i+1)+'\n'+p.join('\n');
  }).join('\n\n')+(contas.length>20?'\n\n… mais '+(contas.length-20)+' contas':'');
 }
 function previewAuthorized(records){
  if(!records.length)return 'Nenhuma unidade válida.';
  return records.slice(0,20).map((r,i)=>'Unidade '+(i+1)+'\n'+r).join('\n\n')+(records.length>20?'\n\n… mais '+(records.length-20)+' unidades':'');
 }

 // Cada TXT deve conter exatamente uma unidade autorizada; não aceita arquivos opacos.
 async function parseTxtFiles(files){
  const list=Array.from(files);if(list.length>2000)throw Error('Selecione no máximo 2000 arquivos por lote.');
  const records=[],seen=new Map();let bytes=0;
  for(let i=0;i<list.length;i++){
   const file=list[i];bytes+=file.size;
   try{
    if(!/\.txt$/i.test(file.name)||file.size>2000000||bytes>2000000)throw Error('Use arquivos TXT; limite total de 2 MB por lote.');
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    const result=parseStockInput(raw,'auto');
    if(result.total!==1||result.records.length!==1)throw Error('O arquivo deve conter exatamente uma unidade autorizada.');
    const record=result.records[0],id=record.split(' | ')[0];
    if(seen.has(id))throw Error('Identificador já selecionado neste lote.');
    seen.set(id,true);records.push(record);
   }catch(err){throw Error('Arquivo '+(i+1)+': '+err.message);}
  }
  return records;
 }
 // Envia em lotes de ate 100. Acumula em "total" (passado pelo chamador) para que um erro no meio nao perca o que ja foi confirmado.
 async function sendImportChunks(offerId,lines,post,total,onProgress,size=IMPORT_CHUNK){
  const parts=Math.ceil(lines.length/size);
  for(let i=0;i<parts;i++){
   if(onProgress)onProgress(i+1,parts);
   const r=await post('/admin/stock/offers/'+offerId+'/import','POST',{text:lines.slice(i*size,(i+1)*size).join('\n')});
   total.added+=Number(r&&r.added)||0;total.duplicates+=Number(r&&r.duplicates)||0;total.too_long+=Number(r&&r.too_long)||0;
  }
  return total;
 }
// <<< LOGICA PURA

 const PLATFORMS=['Material didático','Template','Documento','Design','Produto digital'];
 const LABEL={available:'Disponível',reserved:'Reservada',sold:'Vendida',void:'Inválida'};
 const MOVE={import:'Importada',reserve:'Reservada',release:'Reserva liberada',sold:'Vendida (pago)',delivered:'Entregue (baixada)',void:'Invalidada',restore:'Restaurada',delete:'Removida'};
 const DELIVERY={none:'—',missing:'Pago · faltam unidades',pending:'Pago · aguardando entrega',partial:'Entrega parcial',delivered:'Entregue'};
 const PAY={pending:'Aguardando PIX',paid:'Pago',expired:'Expirado',cancelled:'Cancelado',failed:'Falhou'};
 const MAX_PDF=20*1024*1024;
 const btn=document.createElement('button');btn.id='stockBtn';
 btn.innerHTML='<span class="navicon" aria-hidden="true">◈</span>Central de Estoque';
 document.querySelector('nav').insertBefore(btn,document.getElementById('logoutBtn'));
 const css=document.createElement('style');
 css.textContent='.stk-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:10px 0}.stk-grid div{background:#0c0912;border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-size:13px;color:var(--muted)}.stk-grid b{display:block;font-size:20px;color:#fff}.stk-tag{display:inline-block;width:auto;background:#2a1747;border:1px solid var(--border);color:var(--neon);border-radius:999px;padding:2px 10px;font-size:12px;margin-right:6px}.stk-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.stk-row>*{flex:0 1 auto}.stk-row input,.stk-row select{width:auto;min-width:160px;margin:4px 0}.stk-tbl{width:100%;border-collapse:collapse;font-size:13px}.stk-tbl th,.stk-tbl td{border-bottom:1px solid var(--border);padding:8px;text-align:left;vertical-align:top}.stk-tbl code{font-family:ui-monospace,Consolas,monospace;word-break:break-all;color:#e9ddff}.stk-wrap{overflow-x:auto}.stk-danger{background:#7f1d1d}.stk-danger:hover{background:#991b1b}.stk-ghost{background:transparent}.stk-form label{display:block;margin-top:10px;font-size:13px;color:var(--muted)}.stk-two{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:750px){.stk-two{grid-template-columns:1fr}}';
 css.textContent+='.stk-table-actions{min-width:220px;gap:5px;margin:0}.stk-table-actions button{font-size:12px;padding:6px 9px}.stk-tbl tr[hidden]{display:none}.stk-wrap{max-width:100%}';
 document.head.append(css);
 const css2=document.createElement('style');
 css2.textContent='.stk-ind{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:12px 0}.stk-ind div{background:#0c0912;border:1px solid var(--border);border-radius:10px;padding:10px 12px;font-size:12px;color:var(--muted)}.stk-ind b{display:block;font-size:24px;color:#fff}.stk-ind .warn b{color:#fbbf24}.stk-ok{color:#86efac}.stk-bad{color:#fca5a5}.stk-form .stk-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}';
 document.head.append(css2);
 const send=(path,method,obj)=>api(path,{method,body:obj===undefined?undefined:JSON.stringify(obj)});
 const title=t=>{$('pageTitle').textContent=t};
 const view=(html,handler)=>{$('content').innerHTML=html;$('content').onclick=e=>{const b=e.target.closest('[data-st]');if(!b||b.disabled)return;run(()=>handler(b))}};
 const fmt=d=>{if(!d)return '';const t=new Date(String(d).includes('T')?d:String(d).replace(' ','T')+'Z');return isNaN(t)?esc(d):t.toLocaleString('pt-BR')};
 const stockLine=s=>'<div class="stk-grid"><div>Disponíveis<b>'+s.available+'</b></div><div>Reservadas (PIX aberto)<b>'+s.reserved+'</b></div><div>Vendidas (pagas)<b>'+s.sold+'</b></div><div>Entregues (baixadas)<b>'+(s.delivered||0)+'</b></div><div>Inválidas<b>'+s.void+'</b></div></div>';
 const kib=n=>n==null?'':n>=1048576?(n/1048576).toFixed(1)+' MB':(n/1024).toFixed(1)+' KiB';
 let offers=[];
 const findOffer=id=>offers.find(o=>o.id===id);
 const loadOffers=async()=>{offers=(await api('/admin/stock/offers',{cache:'no-store'})).offers;return offers};

 // ---------- Central ----------
 async function centralView(){
  selectNav('stockBtn');title('Central de Estoque');
  const ov=await api('/admin/stock/overview',{cache:'no-store'});await loadOffers();
  const t=ov.totals,s=ov.summary;
  const card=(l,v,cls)=>'<div'+(cls?' class="'+cls+'"':'')+'>'+l+'<b>'+v+'</b></div>';
  const cats=[...new Set(ov.products.map(p=>p.category))];
  let html='<div class="panel"><div class="stk-row" style="justify-content:space-between"><div><h3>Central de gerenciamento de estoque</h3><p><small>Valores lidos do banco em '+fmt(ov.generated_at)+(ov.released_expired?' · '+ov.released_expired+' reserva(s) vencida(s) liberada(s)':'')+'. “Vendida” = pagamento confirmado; “Entregue” = o comprador já baixou o arquivo.</small></p></div><button data-st="refresh" class="stk-ghost">Atualizar estoque</button></div>'
   +'<div class="stk-ind">'+card('Total em estoque',t.total)+card('Disponíveis',t.available)+card('Reservadas',t.reserved)+card('Vendidas',t.sold)+card('Entregues',t.delivered)+card('Produtos sem estoque',s.without_stock,s.without_stock?'warn':'')+card('Produtos ativos',s.active)+card('Produtos desativados',s.inactive)+'</div>'
   +'<div class="actions"><button data-st="sync-lots" style="background:#059669">🔄 Sincronizar promover</button><button data-st="new">+ Novo produto</button><button data-st="paste">📋 Colar texto</button><button data-st="import" class="stk-ghost">Importar TXT em lote</button><button data-st="pdf" class="stk-ghost">Importar PDFs</button><button class="stk-ghost" data-st="history">Histórico de pedidos</button><button class="stk-ghost" data-st="moves">Movimentações</button></div></div>'
   +'<div class="panel"><h3>Estoque por produto</h3><div class="stk-row"><input id="stkSearch" placeholder="Buscar produto" aria-label="Buscar produto"><select id="stkFilter" aria-label="Categoria"><option value="">Todas as categorias</option>'+cats.map(p=>'<option>'+esc(p)+'</option>').join('')+'</select><select id="stkState" aria-label="Situação"><option value="">Todas as situações</option><option value="active">Ativos</option><option value="inactive">Desativados</option><option value="empty">Sem estoque</option></select></div>'
   +'<p id="stkVisible" role="status"></p><div id="stkList" class="stk-wrap"><table class="stk-tbl"><thead><tr><th>Produto</th><th>Categoria</th><th>Disponíveis</th><th>Reservadas</th><th>Vendidas</th><th>Entregues</th><th>Situação</th><th>Ações</th></tr></thead><tbody>';
  html+=ov.products.map(p=>'<tr data-plat="'+esc(p.category)+'" data-name="'+esc(p.name)+'" data-active="'+(p.active?'1':'0')+'" data-available="'+p.available+'"><td><b>'+esc(p.name)+'</b><br><small>'+money(p.price_cents)+'</small></td><td>'+esc(p.category)+'</td><td>'+p.available+'</td><td>'+p.reserved+'</td><td>'+p.sold+'</td><td>'+p.delivered+(p.awaiting_delivery?'<br><small>'+p.awaiting_delivery+' aguardando</small>':'')+'</td><td>'+(p.active?'Ativo':'Desativado')+(p.available===0?' · Sem estoque':'')+'</td><td><div class="actions stk-table-actions"><button data-st="stock" data-id="'+esc(p.id)+'">Ver estoque</button><button data-st="import" data-id="'+esc(p.id)+'">Adicionar TXT</button><button data-st="pdf" data-id="'+esc(p.id)+'">Adicionar PDFs</button><button data-st="edit" data-id="'+esc(p.id)+'">Editar</button><button data-st="toggle" data-id="'+esc(p.id)+'">'+(p.active?'Desativar':'Ativar')+'</button><button class="stk-danger" data-st="delete" data-id="'+esc(p.id)+'">Excluir</button></div></td></tr>').join('');
  html+='</tbody></table><p id="stkEmpty" hidden>Nenhum produto corresponde aos filtros.</p></div></div>';
  view(html,async b=>{
   const id=b.dataset.id;
   switch(b.dataset.st){
    case 'refresh':await centralView();notice('Estoque atualizado.');return;
    case 'sync-lots':{const r=await send('/admin/stock/sync-lots','POST');await centralView();notice(r.message+(r.skipped?' ('+r.skipped+' ignoradas: produto não encontrado)':''));return}
    case 'new':return offerForm();
    case 'paste':return pasteView(findOffer(id));
    case 'import':return importView(findOffer(id));
    case 'pdf':return pdfImportView(findOffer(id));
    case 'history':return historyView();
    case 'moves':return movesView();
    case 'edit':return offerForm(findOffer(id));
    case 'stock':return stockView(findOffer(id));
    case 'toggle':{const o=findOffer(id);await send('/admin/stock/offers/'+id,'PATCH',{active:!o.active});await centralView();notice('Status atualizado.');return}
    case 'delete':{if(!confirm('Excluir este produto e todo o estoque dele? Só é possível se nunca houve venda.'))return;await send('/admin/stock/offers/'+id,'DELETE');await centralView();notice('Produto excluído.');return}
   }
  });
  const applyFilters=()=>{
   const platform=$('stkFilter').value,state=$('stkState').value,q=$('stkSearch').value.trim().toLocaleLowerCase('pt-BR');let count=0;
   for(const el of document.querySelectorAll('#stkList tr[data-plat]')){
    const m=(!platform||el.dataset.plat===platform)&&(!q||(el.dataset.name+' '+el.dataset.plat).toLocaleLowerCase('pt-BR').includes(q))&&(!state||(state==='active'&&el.dataset.active==='1')||(state==='inactive'&&el.dataset.active==='0')||(state==='empty'&&Number(el.dataset.available)===0));
    el.hidden=!m;if(m)count++;
   }
   $('stkVisible').textContent=count+' de '+ov.products.length+' produtos';$('stkEmpty').hidden=count!==0;
  };
  $('stkFilter').onchange=applyFilters;$('stkState').onchange=applyFilters;$('stkSearch').oninput=applyFilters;applyFilters();
 }

 function offerForm(o=null){
  selectNav('stockBtn');title(o?'Editar produto':'Novo produto');
  view('<form class="panel stk-form" id="stkForm"><datalist id="stkPlats">'+PLATFORMS.map(p=>'<option value="'+esc(p)+'">').join('')+'</datalist>'
   +'<div class="stk-two"><div><label>Categoria</label><input id="sfPlat" list="stkPlats" required maxlength="40" placeholder="Material didático"></div>'
   +'<div><label>Nome do produto</label><input id="sfName" required maxlength="150" placeholder="Apostila de Matemática"></div></div>'
   +'<label>Descrição (aparece na loja)</label><textarea id="sfDesc" rows="4" maxlength="5000"></textarea>'
   +'<div class="stk-two"><div><label>Preço por unidade (R$)</label><input id="sfPrice" type="number" min="0.01" max="1000000" step="0.01" required></div>'
   +'<div><label>Máximo de unidades por compra (1 a 100)</label><input id="sfMax" type="number" min="1" max="100" step="1" value="100"></div></div>'
   +'<div class="stk-two"><div><label>Rótulos dos campos (opcional, separe por vírgula)</label><input id="sfLabels" maxlength="300" placeholder="Título, Descrição, Versão"></div>'
   +'<div><label>Separador dos campos</label><input id="sfSep" maxlength="3" value=":"></div></div>'
   +'<small>Opcional. Não use rótulos de dados de acesso: o servidor recusa credenciais.</small>'
   +'<div class="stk-two"><div><label>Capa do produto (URL HTTPS, opcional)</label><input id="sfImg" type="url" maxlength="2048" placeholder="https://..."><div id="sfCoverBox" style="margin-top:10px"><img id="sfCoverPreview" alt="Prévia da capa" style="width:100%;max-width:320px;aspect-ratio:1.74;object-fit:cover;border-radius:10px" hidden><p id="sfCoverHint" style="font-size:12px;color:var(--mut)">Sem capa: a loja usa o nome da categoria.</p></div></div>'
   +'<div><label>Ordem na vitrine (menor aparece primeiro)</label><input id="sfSort" type="number" step="1" value="0"></div></div>'
   +'<label>Status</label><select id="sfActive"><option value="0">Desativado (oculto na loja)</option><option value="1">Ativo (visível na loja)</option></select>'
   +'<div class="actions"><button type="submit">Salvar produto</button><button type="button" class="stk-ghost" data-st="back">Cancelar</button></div></form>',
   async b=>{if(b.dataset.st==='back')return centralView()});
  if(o){$('sfPlat').value=o.platform;$('sfName').value=o.name;$('sfDesc').value=o.description||'';$('sfPrice').value=(o.price_cents/100).toFixed(2);$('sfMax').value=o.max_per_order;$('sfLabels').value=(o.field_labels||[]).join(', ');$('sfSep').value=o.separator;$('sfImg').value=o.image_url||'';$('sfSort').value=o.sort_order;$('sfActive').value=o.active?'1':'0'}
  const cover=$('sfCoverPreview'),hint=$('sfCoverHint');
  function previewCover(){const v=$('sfImg').value.trim();cover.hidden=true;cover.removeAttribute('src');if(!v){hint.textContent='Sem capa: a loja usa o nome da categoria.';return}try{const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password)throw Error();hint.textContent='Carregando capa…';cover.referrerPolicy='no-referrer';cover.src=u.href}catch{hint.textContent='Use uma URL HTTPS pública de imagem.'}}
  cover.onload=()=>{cover.hidden=false;hint.textContent='Prévia da capa · recorte horizontal'};cover.onerror=()=>{cover.hidden=true;hint.textContent='Não foi possível carregar a imagem. Confira se a URL é pública.'};$('sfImg').addEventListener('change',previewCover);$('sfImg').addEventListener('blur',previewCover);previewCover();
  $('stkForm').onsubmit=e=>{e.preventDefault();run(async()=>{
   const body={platform:$('sfPlat').value.trim(),name:$('sfName').value.trim(),description:$('sfDesc').value,price_cents:Math.round(Number($('sfPrice').value)*100),
    max_per_order:parseInt($('sfMax').value,10)||100,field_labels:$('sfLabels').value.split(',').map(s=>s.trim()).filter(Boolean),separator:$('sfSep').value||':',
    image_url:$('sfImg').value.trim()||null,sort_order:parseInt($('sfSort').value,10)||0,active:$('sfActive').value==='1'};
   await send(o?'/admin/stock/offers/'+o.id:'/admin/stock/offers',o?'PATCH':'POST',body);
   await centralView();notice('Produto salvo.');
  })};
 }

 // ---------- Importação TXT ----------
 async function importView(o){
  selectNav('stockBtn');title('Importação de arquivos TXT');
  const catalogues=await loadOffers();
  if(!catalogues.length){notice('Cadastre um produto primeiro.');return centralView();}
  o=catalogues.find(x=>x.id===o?.id)||catalogues[0];
  let records=[],generation=0,busy=false;
  const refresh=async()=>{const fresh=(await loadOffers()).find(x=>x.id===o.id);if(!fresh)throw Error('Produto não encontrado.');Object.assign(o,fresh);const node=$('stkImportTotals');if(node&&node.isConnected)node.innerHTML=stockLine(o.stock);};
  view('<div class="panel stk-form"><h3>Adicionar arquivos TXT ao estoque</h3><p><small>Um arquivo autorizado = uma unidade · até 2000 arquivos e 2 MB por lote.</small></p>'
   +'<label for="stkTarget">Produto que receberá as unidades</label><select id="stkTarget">'+catalogues.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===o.id?' selected':'')+'>'+esc(x.platform+' · '+x.name)+'</option>').join('')+'</select><div id="stkImportTotals">'+stockLine(o.stock)+'</div>'
   +'<label for="stkFile">Selecione os arquivos .txt</label><input type="file" id="stkFile" accept=".txt,text/plain" multiple>'
   +'<p><small>UTF-8. Cada arquivo contém um Identificador único e campos descritivos autorizados: Informações, Descrição, Instruções, Referência, Ano, Idioma, Versão ou Categoria. Não inclua dados de acesso, links ou segredos.</small></p>'
   +'<p id="stkCount" role="status">0 unidades identificadas</p><details open><summary>Prévia (até 20 unidades)</summary><pre id="stkPreview" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow:auto">Nenhuma unidade válida.</pre></details>'
   +'<div class="actions"><button class="stk-ghost" data-st="clear-input">Limpar seleção</button><button data-st="go" id="stkGo" disabled>Importar</button><button class="stk-ghost" data-st="refresh">Atualizar estoque</button><button class="stk-ghost" data-st="stock">Ver estoque</button><button class="stk-ghost" data-st="back">Voltar</button></div><p id="stkResult" role="status"></p></div>',async b=>{
    if(busy)return;
    if(b.dataset.st==='back')return centralView();
    if(b.dataset.st==='stock')return stockView(o);
    if(b.dataset.st==='refresh'){await refresh();notice('Estoque atualizado.');return}
    if(b.dataset.st==='clear-input'){generation++;records=[];file.value='';status.textContent='';paint();return;}
    if(b.dataset.st!=='go'||!records.length)return;
    if(!confirm('Adicionar '+records.length+' unidade(s) ao produto '+o.name+'?'))return;
    const lines=records.slice(),total={added:0,duplicates:0,too_long:0};busy=true;
    const controls=[...document.querySelectorAll('#content [data-st]')];controls.forEach(x=>x.disabled=true);file.disabled=true;target.disabled=true;
    try{await sendImportChunks(o.id,lines,send,total,(n,parts)=>{status.textContent='Enviando lote '+n+' de '+parts+'…'});status.textContent='Concluído: '+total.added+' adicionadas; '+total.duplicates+' repetidas.';records=[];file.value='';}
    catch(err){status.textContent='Importação interrompida: '+err.message+'. '+total.added+' unidades confirmadas. Consulte o estoque antes de reenviar.';}
    finally{try{await refresh();status.textContent+=' Disponíveis agora: '+o.stock.available+'.';}catch{status.textContent+=' Atualize o estoque manualmente.';}
     busy=false;file.disabled=false;target.disabled=false;controls.forEach(x=>x.disabled=false);if(file.isConnected)paint();}
   });
  const file=$('stkFile'),target=$('stkTarget'),status=$('stkResult'),go=$('stkGo'),count=$('stkCount'),preview=$('stkPreview');
  const paint=()=>{count.textContent=records.length+' unidades identificadas';go.disabled=busy||!records.length;preview.textContent=previewAuthorized(records);};
  target.onchange=()=>{const next=catalogues.find(x=>x.id===target.value);if(!next)return;if((file.files.length||records.length)&&!confirm('Trocar de produto e descartar a seleção?')){target.value=o.id;return;}generation++;run(()=>importView(next));};
  file.onchange=async()=>{const current=++generation;records=[];paint();status.textContent='Validando arquivos…';
   try{const next=await parseTxtFiles(file.files);if(current!==generation||!file.isConnected)return;records=next;status.textContent='';paint();}
   catch(err){if(current!==generation||!file.isConnected)return;records=[];file.value='';paint();status.textContent=err.message;}
  };
 }

 // ---------- V69.46: Colar texto (acessível: só copiar e colar, sem arquivo) ----------
 // Usa as MESMAS regras da importação TXT (parseStockInput) e o mesmo envio (sendImportChunks).
 async function pasteView(o){
  selectNav('stockBtn');title('Colar texto no estoque');
  const catalogues=await loadOffers();
  if(!catalogues.length){notice('Cadastre um produto primeiro.');return centralView();}
  o=catalogues.find(x=>x.id===o?.id)||catalogues[0];
  let records=[],contas=[],contaMode=false,busy=false;
  const MODEL='Identificador: ITEM-001\nInformações: texto da unidade\nInstruções: como usar\n\nIdentificador: ITEM-002\nInformações: texto da unidade\nInstruções: como usar';
  const MODEL_CONTA='Usuário: user123\nSenha: minhasenha\nE-mail: email@exemplo.com\nSenha E-mail: senhadoemail\n\nUsuário: user456\nSenha: outrasenha\nE-mail: outro@exemplo.com\nSenha E-mail: outrasenha';
  const refresh=async()=>{const fresh=(await loadOffers()).find(x=>x.id===o.id);if(fresh){Object.assign(o,fresh);const n=$('stkPasteTotals');if(n&&n.isConnected)n.innerHTML=stockLine(o.stock);}};
  view('<style>.stk-paste textarea{width:100%;min-height:260px;font-size:16px;line-height:1.5}.stk-paste .big{font-size:20px;padding:18px 26px;min-height:64px}.stk-paste .stk-msg{font-size:18px;margin:12px 0;min-height:26px}.stk-paste .stk-msg.err{color:#f87171}.stk-paste .stk-msg.ok{color:#4ade80}</style>'
   +'<div class="panel stk-form stk-paste"><h3>Colar texto no estoque</h3>'
   +'<p><small>Copie o texto pronto e clique em <b>Colar agora</b>. Pode ser um bloco ou vários blocos seguidos, separados por linha em branco ou numerados (1., 2.…). Cada bloco vira uma unidade. Valem as mesmas regras da importação TXT: Identificador único e campos descritivos autorizados, sem dados de acesso.</small></p>'
   +'<label for="stkPasteTarget">Produto que receberá as unidades</label><select id="stkPasteTarget">'+catalogues.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===o.id?' selected':'')+'>'+esc(x.platform+' · '+x.name)+'</option>').join('')+'</select><div id="stkPasteTotals">'+stockLine(o.stock)+'</div>'
   +'<div class="actions"><button class="big" data-st="paste-clip" id="stkPasteClip">📋 Colar agora</button><button class="big" data-st="paste-go" id="stkPasteGo" disabled>✔ Adicionar ao estoque</button><button class="big" data-st="paste-go-contas" id="stkPasteGoContas" disabled style="background:#059669">✔ Enviar contas ao rabbit-lots</button></div>'
   +'<p id="stkPasteMode" style="font-size:13px;color:var(--muted)"></p>'
   +'<p id="stkPasteMsg" class="stk-msg" role="status" aria-live="polite">Nada colado ainda.</p>'
   +'<label for="stkPasteText">Texto colado (também aceita Ctrl+V ou botão direito → Colar)</label><textarea id="stkPasteText" spellcheck="false"></textarea>'
   +'<details><summary>Prévia (até 20 unidades)</summary><pre id="stkPastePreview" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow:auto">Nenhuma unidade válida.</pre></details>'
   +'<div class="actions"><button class="stk-ghost" data-st="paste-clear">Limpar</button><button class="stk-ghost" data-st="paste-model">Copiar modelo de texto</button><button class="stk-ghost" data-st="paste-stock">Ver estoque</button><button class="stk-ghost" data-st="paste-back">Voltar</button></div></div>',
   async b=>{
    if(busy)return;
    const st=b.dataset.st;
    if(st==='paste-back')return centralView();
    if(st==='paste-stock')return stockView(o);
    if(st==='paste-clear'){area.value='';check();area.focus();return}
    if(st==='paste-model'){const m=contaMode?MODEL_CONTA:MODEL;try{await navigator.clipboard.writeText(m);say('Modelo copiado. Cole no WhatsApp ou no bloco de notas para preparar os textos.',true);}catch{area.value=m;check();say('Não foi possível copiar sozinho; o modelo foi colocado no campo.',true);}return}
    if(st==='paste-clip'){
     try{const t=await navigator.clipboard.readText();if(!t||!t.trim()){say('A área de transferência está vazia. Copie o texto e clique de novo.');return}area.value=t;check();}
     catch{say('O navegador não deixou ler a área de transferência. Clique no campo abaixo e cole com Ctrl+V ou botão direito → Colar.');area.focus();}
     return;
    }
    if(st==='paste-go-contas'&&contas.length&&contaMode){
     if(!confirm('Enviar '+contas.length+' conta(s) para o rabbit-lots (produto: '+o.name+')?'))return;
     busy=true;
     const controls=[...document.querySelectorAll('#content [data-st]')];controls.forEach(x=>x.disabled=true);area.disabled=true;target.disabled=true;
     try{
      const r=await send('/admin/stock/import-contas','POST',{contas,onde:o.name});
      say('Pronto: '+r.added+' conta(s) adicionada(s) ao rabbit-lots'+(r.duplicates?'; '+r.duplicates+' já existiam':'')+(r.invalid?'; '+r.invalid+' recusada(s) (falta senha ou tem caractere | )':'')+'.\nUse "Sincronizar promover" para trazer ao estoque.',true);
      area.value='';contas=[];contaMode=false;
     }catch(err){say('Erro: '+err.message);}
     finally{busy=false;area.disabled=false;target.disabled=false;controls.forEach(x=>x.disabled=false);paint();}
     return;
    }
    if(st!=='paste-go'||!records.length)return;
    if(!confirm('Adicionar '+records.length+' unidade(s) ao produto '+o.name+'?'))return;
    const total={added:0,duplicates:0,too_long:0};busy=true;
    const controls=[...document.querySelectorAll('#content [data-st]')];controls.forEach(x=>x.disabled=true);area.disabled=true;target.disabled=true;
    try{
     await sendImportChunks(o.id,records.slice(),send,total,(n,parts)=>say('Enviando lote '+n+' de '+parts+'…',true));
     say('Pronto: '+total.added+' adicionada(s)'+(total.duplicates?'; '+total.duplicates+' já existiam e foram ignoradas':'')+'. Pode colar o próximo texto.',true);
     area.value='';records=[];
    }catch(err){say('Envio interrompido: '+err.message+'. '+total.added+' unidade(s) confirmadas. Confira o estoque antes de colar de novo.');}
    finally{busy=false;area.disabled=false;target.disabled=false;controls.forEach(x=>x.disabled=false);try{await refresh();}catch{}paint();}
   });
  const area=$('stkPasteText'),target=$('stkPasteTarget'),msg=$('stkPasteMsg'),go=$('stkPasteGo'),goContas=$('stkPasteGoContas'),modeLabel=$('stkPasteMode'),preview=$('stkPastePreview');
  const say=(t,ok)=>{msg.textContent=t;msg.classList.toggle('ok',!!ok);msg.classList.toggle('err',!ok);};
  const paint=()=>{
   go.disabled=busy||!records.length||contaMode;
   goContas.disabled=busy||!contas.length||!contaMode;
   go.hidden=contaMode;goContas.hidden=!contaMode;
   preview.textContent=contaMode?previewContas(contas):previewAuthorized(records);
   modeLabel.textContent=contaMode?'Modo: Contas (Usuário/Senha/E-mail detectados → rabbit-lots)':'Modo: Estoque autorizado (campos descritivos → estoque direto)';
  };
  const check=()=>{
   records=[];contas=[];contaMode=false;
   const raw=area.value;
   if(!raw.trim()){say('Nada colado ainda.',true);paint();return}
   if(isContaText(raw)){
    contaMode=true;
    contas=parseContasInput(raw);
    say(contas.length?contas.length+' conta(s) identificada(s). Clique em Enviar contas ao rabbit-lots.':'Texto parece ter dados de conta, mas nenhuma conta completa foi encontrada (precisa de pelo menos e-mail ou usuário + senha).',contas.length>0);
    paint();return;
   }
   try{const r=parseStockInput(raw,'auto');records=r.records;say(records.length?records.length+' unidade(s) prontas'+(r.duplicates?' ('+r.duplicates+' repetida(s) no texto foram juntadas)':'')+'. Clique em Adicionar ao estoque.':'Nenhuma unidade encontrada no texto.',records.length>0);}
   catch(err){say(err.message);}
   paint();
  };
  area.addEventListener('input',check);
  target.onchange=()=>{const next=catalogues.find(x=>x.id===target.value);if(!next)return;if(records.length&&!confirm('Trocar de produto? O texto colado continua no campo.')){target.value=o.id;return;}o=next;refresh().catch(()=>{});};
  $('stkPasteClip').focus();
 }

 // ---------- Importação de PDFs (até 20 MB, armazenados no R2) ----------
 async function pdfImportView(o){
  selectNav('stockBtn');title('Importação de PDFs');
  const catalogues=await loadOffers();
  o=catalogues.find(x=>x.id===o?.id)||catalogues[0];if(!o){notice('Cadastre um produto primeiro.');return centralView();}
  let files=[],busy=false;const outcomes=new Map();
  const refresh=async()=>{const fresh=(await loadOffers()).find(x=>x.id===o.id);if(fresh){Object.assign(o,fresh);if($('stkPdfTotals'))$('stkPdfTotals').innerHTML=stockLine(o.stock);}};
  view('<div class="panel stk-form"><h3>Adicionar PDFs ao estoque</h3><p><small>Uma unidade por arquivo, na ordem exibida · até 20 MB cada. O servidor recusa PDFs criptografados, com JavaScript, anexos ou conteúdo ativo, com dados de acesso ou links de convite (verificação automática de melhor esforço). O arquivo aprovado é guardado sem alterações. Arquivos repetidos são identificados.</small></p>'
   +'<label for="stkPdfTarget">Produto que receberá as unidades</label><select id="stkPdfTarget">'+catalogues.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===o.id?' selected':'')+'>'+esc(x.platform+' · '+x.name)+'</option>').join('')+'</select><div id="stkPdfTotals">'+stockLine(o.stock)+'</div>'
   +'<label for="stkPdfFile">Selecionar PDFs</label><input id="stkPdfFile" type="file" accept=".pdf,application/pdf" multiple>'
   +'<label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="stkPdfAttest" style="width:auto;margin-top:4px"><span>Confirmo que tenho direito de distribuir estes arquivos e que eles não contêm credenciais, convites ou conteúdo não autorizado.</span></label>'
   +'<p id="stkPdfCount">0 arquivos</p><ol id="stkPdfList" style="max-height:250px;overflow:auto"></ol><div class="actions"><button data-st="pdf-upload" id="stkPdfGo" disabled>Importar</button><button data-st="pdf-clear" class="stk-ghost">Limpar seleção</button><button data-st="pdf-sort" class="stk-ghost">Ordenar por nome</button><button data-st="pdf-refresh" class="stk-ghost">Atualizar estoque</button><button data-st="pdf-stock" class="stk-ghost">Ver estoque</button><button data-st="pdf-back" class="stk-ghost">Voltar</button></div><pre id="stkPdfResult" style="white-space:pre-wrap" role="status"></pre></div>',async b=>{
    if(busy)return;
    if(b.dataset.st==='pdf-back')return centralView();
    if(b.dataset.st==='pdf-stock')return stockView(o);
    if(b.dataset.st==='pdf-refresh'){await refresh();notice('Estoque atualizado.');return}
    if(b.dataset.st==='pdf-clear'){files=[];outcomes.clear();$('stkPdfFile').value='';$('stkPdfResult').textContent='';paint();return}
    if(b.dataset.st==='pdf-sort'){files.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR',{numeric:true}));paint();return;}
    const pending=files.filter(f=>!outcomes.has(f));
    if(b.dataset.st!=='pdf-upload'||!pending.length)return;
    if(!$('stkPdfAttest').checked)throw Error('Marque a confirmação de direito de distribuição antes de importar.');
    if(!confirm('Enviar '+pending.length+' arquivo(s) para '+o.name+'?'))return;
    busy=true;const input=$('stkPdfFile'),target=$('stkPdfTarget'),result=$('stkPdfResult'),controls=[...document.querySelectorAll('#content [data-st]')];
    input.disabled=target.disabled=true;controls.forEach(x=>x.disabled=true);
    let added=0,duplicates=0,rejected=0,unconfirmed=0;
    const mark=(file,state,message)=>{outcomes.set(file,{state,message});paint();};
    try{for(const [i,file] of pending.entries()){
     result.textContent='Enviando '+(i+1)+' de '+pending.length+' · '+added+' adicionados';
     if(!file.size){rejected++;mark(file,'Recusado','Arquivo vazio');continue;}
     if(file.size>MAX_PDF){rejected++;mark(file,'Recusado','Excede 20 MB');continue;}
     mark(file,'Enviando','');
     try{
      const r=await fetch(API+'/admin/stock/offers/'+encodeURIComponent(o.id)+'/import-pdf?attest=1&filename='+encodeURIComponent(file.name),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/pdf'},body:file});
      let body;try{body=await r.json();}catch{body=null;}
      if(r.status>=500||!body){unconfirmed++;mark(file,'Não confirmado','Verifique o estoque antes de reenviar (HTTP '+r.status+').');continue;}
      if(!r.ok){rejected++;mark(file,'Recusado',body.error||'HTTP '+r.status);continue;}
      if(body.added===1&&body.duplicates===0){added++;mark(file,'Adicionado',kib(body.size_bytes));}
      else if(body.added===0&&body.duplicates===1){duplicates++;mark(file,'Duplicado','Nenhuma unidade adicionada');}
      else{unconfirmed++;mark(file,'Não confirmado','Resposta inesperada. Verifique o estoque.');}
     }catch{unconfirmed++;mark(file,'Não confirmado','Falha de comunicação. Verifique o estoque antes de reenviar.');}
    }}finally{busy=false;input.disabled=target.disabled=false;controls.forEach(x=>x.disabled=false);paint();result.textContent=added+' adicionados · '+duplicates+' duplicados · '+rejected+' recusados · '+unconfirmed+' não confirmados.';try{await refresh();result.textContent+='\nDisponíveis: '+o.stock.available;}catch{result.textContent+='\nAtualize o estoque.';}}
   });
  const paint=()=>{const pending=files.filter(f=>!outcomes.has(f)).length;$('stkPdfCount').textContent=files.length+' arquivos selecionados · '+pending+' aguardando envio';$('stkPdfGo').disabled=busy||!pending;$('stkPdfList').innerHTML=files.map(f=>{const oc=outcomes.get(f);return '<li>'+esc(f.name)+' <small>('+esc(kib(f.size))+')</small> — '+esc(oc?oc.state+(oc.message?': '+oc.message:''):'Aguardando envio')+'</li>';}).join('');};
  $('stkPdfFile').onchange=e=>{files=Array.from(e.target.files);outcomes.clear();$('stkPdfResult').textContent='';paint();};
  $('stkPdfTarget').onchange=e=>{if(files.length&&!confirm('Trocar de produto e descartar a seleção?')){e.target.value=o.id;return;}run(()=>pdfImportView(catalogues.find(x=>x.id===e.target.value)));};
 }

 // ---------- Estoque de um produto ----------
 async function stockView(o,st={status:'available',q:'',offset:0,limit:100}){
  selectNav('stockBtn');title('Estoque · '+o.name);
  const qs='status='+encodeURIComponent(st.status)+'&q='+encodeURIComponent(st.q)+'&limit='+st.limit+'&offset='+st.offset;
  const r=await api('/admin/stock/offers/'+o.id+'/items?'+qs);
  const fresh=(await loadOffers()).find(x=>x.id===o.id);if(fresh)Object.assign(o,fresh);
  const sel=['available','reserved','sold','void','all'].map(s=>'<option value="'+s+'"'+(s===st.status?' selected':'')+'>'+(LABEL[s]||'Todas')+'</option>').join('');
  const rows=r.items.map((it,i)=>'<tr><td><input type="checkbox" class="stkSel" value="'+esc(it.id)+'" style="width:auto;margin:0"></td><td>'+(st.offset+i+1)+'</td><td><code style="white-space:pre-wrap">'+esc(it.pdf_name?it.pdf_name+(it.pdf_size?' ('+kib(it.pdf_size)+')':''):formatAuthorizedBlock(it.data))+'</code><br><small>'+esc(it.id)+'</small></td><td>'+esc(LABEL[it.status]||it.status)+(it.delivered_at?'<br><small>Entregue '+fmt(it.delivered_at)+'</small>':'')+'</td><td>'+esc(it.buyer_email||'')+'<br><small>'+esc(it.order_id||'')+'</small><br><small>'+fmt(it.sold_at||it.created_at)+'</small></td><td>'+(it.status==='sold'&&!it.pdf_name?'<button data-st="replace" data-id="'+esc(it.id)+'">Substituir</button>':'')+'</td></tr>').join('');
  const page=Math.floor(st.offset/st.limit)+1,pages=Math.max(1,Math.ceil(r.total/st.limit));
  view('<div class="panel"><h3><span class="stk-tag">'+esc(o.platform)+'</span>'+esc(o.name)+'</h3>'+stockLine(o.stock)
   +'<div class="stk-row"><select id="stkStatus" aria-label="Status">'+sel+'</select><input id="stkQ" placeholder="Buscar unidade ou arquivo…" value="'+esc(st.q)+'"><button data-st="search">Buscar</button><button class="stk-ghost" data-st="import">+ Adicionar TXT</button><button data-st="pdf">+ Adicionar PDFs</button><button class="stk-ghost" data-st="back">Voltar</button></div>'
   +'<div class="actions"><button class="stk-ghost" data-st="selall">Marcar página</button><button data-st="void">Invalidar marcadas</button><button data-st="restore">Restaurar marcadas</button><button class="stk-danger" data-st="remove">Remover marcadas</button><button class="stk-ghost" data-st="export">Baixar .txt ('+esc(LABEL[st.status]||'todas')+')</button><button class="stk-danger" data-st="clear">Limpar estoque disponível</button><button class="stk-ghost" data-st="moves">Movimentações deste produto</button></div>'
   +'<p><small>Unidades vendidas ou reservadas por pedido pago nunca são apagadas. “Invalidar” tira a unidade da venda; “Substituir” entrega outra ao cliente que recebeu uma unidade ruim (só TXT).</small></p>'
   +'<div class="stk-wrap"><table class="stk-tbl"><tr><th></th><th>#</th><th>Unidade</th><th>Status</th><th>Comprador / data</th><th></th></tr>'+(rows||'<tr><td colspan="6">Nenhuma unidade neste filtro.</td></tr>')+'</table></div>'
   +'<div class="actions"><button class="stk-ghost" data-st="prev" '+(st.offset<=0?'disabled':'')+'>← Anterior</button><small>Página '+page+' de '+pages+' · '+r.total+' unidades</small><button class="stk-ghost" data-st="next" '+(st.offset+st.limit>=r.total?'disabled':'')+'>Próxima →</button></div></div>',
   async b=>{
    const ids=()=>[...document.querySelectorAll('.stkSel:checked')].map(x=>x.value);
    const again=(next={})=>stockView(o,{...st,...next});
    const need=()=>{const l=ids();if(!l.length)throw Error('Marque pelo menos uma unidade.');if(l.length>500)throw Error('Marque no máximo 500 por vez.');return l};
    switch(b.dataset.st){
     case 'back':return centralView();
     case 'import':return importView(o);
     case 'pdf':return pdfImportView(o);
     case 'moves':return movesView(o.id);
     case 'search':return again({status:$('stkStatus').value,q:$('stkQ').value.trim(),offset:0});
     case 'prev':return again({offset:Math.max(0,st.offset-st.limit)});
     case 'next':return again({offset:st.offset+st.limit});
     case 'selall':{const boxes=[...document.querySelectorAll('.stkSel')];const all=boxes.every(x=>x.checked);boxes.forEach(x=>x.checked=!all);return}
     case 'void':{const l=need();const x=await send('/admin/stock/items/void','POST',{ids:l});await again();notice(x.updated+' unidade(s) invalidada(s). Só unidades disponíveis podem ser invalidadas.');return}
     case 'restore':{const l=need();const x=await send('/admin/stock/items/restore','POST',{ids:l});await again();notice(x.updated+' unidade(s) voltaram ao estoque.');return}
     case 'remove':{const l=need();if(!confirm('Remover '+l.length+' unidade(s) do estoque? Isso não pode ser desfeito.'))return;const x=await send('/admin/stock/items/delete','POST',{ids:l});await again();notice(x.deleted+' unidade(s) removida(s).');return}
     case 'clear':{if(!confirm('Apagar TODAS as unidades disponíveis deste produto? Vendidas e reservadas por pedido pago são mantidas.'))return;const x=await send('/admin/stock/items/delete','POST',{clear_available_for:o.id});await again({offset:0});notice(x.deleted+' unidade(s) removida(s).');return}
     case 'replace':{if(!confirm('Invalidar esta unidade e entregar outra ao cliente?'))return;const x=await send('/admin/stock/items/'+b.dataset.id+'/replace','POST');await again();notice(x.replaced?'Unidade substituída; o cliente já vê a nova.':'Unidade invalidada, mas não há estoque para repor. Importe unidades e use “Reprocessar” no histórico.');return}
     case 'export':{const res=await fetch(API+'/admin/stock/offers/'+o.id+'/export?status='+(st.status==='all'?'available':st.status),{headers:{Authorization:'Bearer '+token}});if(!res.ok)throw Error('Falha ao exportar');const u=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=u;a.download='estoque-'+(st.status==='all'?'available':st.status)+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);return}
    }
   });
 }

 // ---------- Histórico de pedidos e entregas ----------
 async function historyView(f={range:'all',status:'',offer_id:'',offset:0}){
  selectNav('stockBtn');title('Histórico de pedidos e entregas');
  await loadOffers();
  const qs=new URLSearchParams({range:f.range,limit:'50',offset:String(f.offset)});if(f.status)qs.set('status',f.status);if(f.offer_id)qs.set('offer_id',f.offer_id);
  const r=await api('/admin/stock/history?'+qs.toString(),{cache:'no-store'});
  const opt=(list,cur)=>list.map(([v,l])=>'<option value="'+esc(v)+'"'+(v===cur?' selected':'')+'>'+esc(l)+'</option>').join('');
  const rows=r.orders.map(x=>'<tr><td>'+fmt(x.created_at)+'<br><small>'+esc(x.order_id)+'</small></td><td>'+esc(x.buyer_email)+'</td><td><span class="stk-tag">'+esc(x.category)+'</span>'+esc(x.offer_name)+'<br><small>'+x.quantity+' un.</small></td><td>'+money(x.total_cents)+'<br><small>Pago: '+money(x.paid_cents)+'</small></td><td>'+esc(PAY[x.payment_status]||x.payment_status||'—')+'<br><small>'+esc(x.payment_id||'')+(x.provider_payment_id?'<br>'+esc(x.provider_payment_id):'')+'</small></td><td>'+esc(DELIVERY[x.delivery_status]||x.delivery_status)+'<br><small>'+x.delivered_units+' de '+x.quantity+' baixadas</small></td><td>'+(x.units.length?x.units.map(u=>'<small>'+esc(u.id)+(u.filename?' · '+esc(u.filename):'')+(u.delivered_at?' · entregue '+fmt(u.delivered_at):' · não baixada')+'</small>').join('<br>'):'<small>—</small>')+'</td><td>'+(x.missing?'<button data-st="redeliver" data-id="'+esc(x.order_id)+'">Reprocessar entrega</button>':'')+'</td></tr>').join('');
  const page=Math.floor(f.offset/50)+1,pages=Math.max(1,Math.ceil(r.total/50));
  view('<div class="panel"><div class="actions"><button class="stk-ghost" data-st="back">← Voltar</button></div>'
   +'<div class="stk-row"><select id="hRange" aria-label="Período">'+opt([['day','Últimas 24 horas'],['week','Últimos 7 dias'],['month','Últimos 30 dias'],['all','Todo o período']],f.range)+'</select>'
   +'<select id="hOffer" aria-label="Produto"><option value="">Todos os produtos</option>'+opt(offers.map(o=>[o.id,o.name]),f.offer_id)+'</select>'
   +'<select id="hStatus" aria-label="Situação"><option value="">Todas as situações</option>'+opt([['pending','Aguardando PIX'],['failed','Expirado/cancelado'],['paid','Pago'],['awaiting_delivery','Pago · aguardando entrega'],['delivered','Entregue'],['missing','Pago · faltam unidades']],f.status)+'</select><button data-st="apply">Filtrar</button></div>'
   +'<p><small>'+r.total+' pedido(s) · total pago no filtro: '+money(r.paid_cents)+'</small></p>'
   +'<div class="stk-wrap"><table class="stk-tbl"><tr><th>Data / pedido</th><th>Comprador</th><th>Produto</th><th>Valor</th><th>Pagamento</th><th>Entrega</th><th>Unidades</th><th></th></tr>'+(rows||'<tr><td colspan="8">Nenhum pedido neste filtro.</td></tr>')+'</table></div>'
   +'<div class="actions"><button class="stk-ghost" data-st="prev" '+(f.offset<=0?'disabled':'')+'>← Anterior</button><small>Página '+page+' de '+pages+'</small><button class="stk-ghost" data-st="next" '+(f.offset+50>=r.total?'disabled':'')+'>Próxima →</button></div></div>',
   async b=>{
    const cur=()=>({range:$('hRange').value,status:$('hStatus').value,offer_id:$('hOffer').value,offset:0});
    switch(b.dataset.st){
     case 'back':return centralView();
     case 'apply':return historyView(cur());
     case 'prev':return historyView({...f,offset:Math.max(0,f.offset-50)});
     case 'next':return historyView({...f,offset:f.offset+50});
     case 'redeliver':{const x=await send('/admin/stock/orders/'+b.dataset.id+'/redeliver','POST');await historyView(f);notice(x.assigned>=x.quantity?'Pedido entregue por completo.':'Entregue '+x.assigned+' de '+x.quantity+'. Faltam unidades no estoque.');return}
    }
   });
 }

 // ---------- Movimentações ----------
 async function movesView(offerId='',f={range:'week',type:'',offset:0}){
  selectNav('stockBtn');title('Movimentações de estoque');
  await loadOffers();
  const qs=new URLSearchParams({range:f.range,limit:'50',offset:String(f.offset)});if(f.type)qs.set('type',f.type);if(offerId)qs.set('offer_id',offerId);
  const r=await api('/admin/stock/movements?'+qs.toString(),{cache:'no-store'});
  const opt=(list,cur)=>list.map(([v,l])=>'<option value="'+esc(v)+'"'+(v===cur?' selected':'')+'>'+esc(l)+'</option>').join('');
  const rows=r.movements.map(m=>'<tr><td>'+fmt(m.created_at)+'</td><td>'+esc(MOVE[m.type]||m.type)+'</td><td>'+esc(m.offer_name||'(produto removido)')+'<br><small>'+esc(m.category||'')+'</small></td><td>'+esc(m.filename||'')+'<br><small>'+esc(m.item_id)+'</small></td><td>'+esc(m.buyer_email||'')+'<br><small>'+esc(m.order_id||'')+'</small></td><td><small>'+esc(m.note||'')+'</small></td></tr>').join('');
  const page=Math.floor(f.offset/50)+1,pages=Math.max(1,Math.ceil(r.total/50));
  view('<div class="panel"><div class="actions"><button class="stk-ghost" data-st="back">← Voltar</button></div>'
   +'<div class="stk-row"><select id="mRange" aria-label="Período">'+opt([['day','Últimas 24 horas'],['week','Últimos 7 dias'],['month','Últimos 30 dias'],['all','Todo o período']],f.range)+'</select>'
   +'<select id="mOffer" aria-label="Produto"><option value="">Todos os produtos</option>'+opt(offers.map(o=>[o.id,o.name]),offerId)+'</select>'
   +'<select id="mType" aria-label="Tipo"><option value="">Todos os tipos</option>'+opt(Object.entries(MOVE),f.type)+'</select><button data-st="apply">Filtrar</button></div>'
   +'<p><small>'+r.total+' movimentação(ões). O registro é gravado pelo banco a cada mudança de estado, inclusive pelo checkout e pela confirmação do PIX.</small></p>'
   +'<div class="stk-wrap"><table class="stk-tbl"><tr><th>Data</th><th>Movimentação</th><th>Produto</th><th>Unidade</th><th>Comprador / pedido</th><th>Obs.</th></tr>'+(rows||'<tr><td colspan="6">Nenhuma movimentação neste filtro.</td></tr>')+'</table></div>'
   +'<div class="actions"><button class="stk-ghost" data-st="prev" '+(f.offset<=0?'disabled':'')+'>← Anterior</button><small>Página '+page+' de '+pages+'</small><button class="stk-ghost" data-st="next" '+(f.offset+50>=r.total?'disabled':'')+'>Próxima →</button></div></div>',
   async b=>{
    switch(b.dataset.st){
     case 'back':return centralView();
     case 'apply':return movesView($('mOffer').value,{range:$('mRange').value,type:$('mType').value,offset:0});
     case 'prev':return movesView(offerId,{...f,offset:Math.max(0,f.offset-50)});
     case 'next':return movesView(offerId,{...f,offset:f.offset+50});
    }
   });
 }

 btn.onclick=()=>run(centralView);
})();
