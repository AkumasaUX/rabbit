export function parseStockInput(text,mode='auto'){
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
