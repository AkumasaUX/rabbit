// V6.5.0 - gestao de entrega ZIP premium. Nenhum arquivo enviado e executado ou modificado; so armazenado e conferido por SHA-256.
(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const btn=document.createElement('button');btn.id='premiumBtn';btn.textContent='Central de Entregaveis';
 document.querySelector('nav').insertBefore(btn,document.getElementById('logoutBtn'));
 btn.onclick=()=>{selectNav(btn.id);$('pageTitle').textContent='Central de Entregaveis';
  $('content').innerHTML='<div class="card"><h3>Produto</h3><p>Use apenas arquivo premium proprio ou autorizado, sem cobrancas de terceiros. O arquivo e guardado intacto; nada e executado. Ativacao comercial bloqueada ate revisao autorizada.</p><label>ID do produto<input id="pzProduct"></label><button id="pzLoad">Carregar</button></div>'
  +'<div class="card"><h3>Tipo de entrega e diferencas (exibido ao cliente antes da compra)</h3><label>Tipo<select id="pzType"><option value="premium_zip">ZIP premium privado</option><option value="standard">Convencional</option><option value="hosted">Hospedado</option></select></label><label>Diferencas entre amostra e produto<textarea id="pzDiff" rows="4" style="width:100%" maxlength="2000"></textarea></label><button id="pzSaveProfile">Salvar tipo e descricao</button></div>'
  +'<div class="card"><h3>Enviar nova versao (rascunho)</h3><label>Versao<input id="pzVersion" placeholder="1.0.0"></label><label>Notas<input id="pzNotes" maxlength="500"></label><input type="file" id="pzFile" accept=".zip"><button id="pzUpload">Enviar como rascunho</button></div>'
  +'<div class="card"><h3>Estoque digital e versoes</h3><p id="pzStock">Carregue um produto.</p><button id="pzPause" disabled>Retirar do estoque (pausar novas vendas)</button><div id="pzList"></div></div>'
  +'<div class="card"><h3>Adicionar tutorial a um rascunho</h3><label>ID do rascunho<input id="pzDeliv"></label><label>Tipo<select id="pzKind"><option value="install">Instalacao</option><option value="payments">Configuracao posterior de pagamentos (opcional)</option></select></label><label>Titulo<input id="pzTitle" maxlength="120"></label><label>Texto<textarea id="pzBody" rows="6" style="width:100%" maxlength="8000"></textarea></label><button id="pzAddTut">Salvar tutorial</button></div>';
  const pid=()=>$('pzProduct').value.trim();
  const post=(path,obj)=>api(path,{method:'POST',body:JSON.stringify(obj)});
  async function list(){const r=await api('/admin/premium/overview?product_id='+encodeURIComponent(pid()));
   if(r.profile){$('pzType').value=r.profile.delivery_type;$('pzDiff').value=r.profile.differences}
   const labels={not_found:'Produto nao encontrado',not_configured:'Entrega ZIP nao configurada',paused:'Fora do estoque / vendas pausadas',pending_review:'Arquivo em revisao; indisponivel para venda',empty:'Sem arquivo ativo / sem estoque',available:'Arquivo ativo / estoque digital'};
   $('pzStock').textContent=labels[r.stock_state]||'Estado desconhecido';
   $('pzPause').disabled=!r.profile||r.profile.delivery_type!=='premium_zip'||r.stock_state==='paused';
   $('pzList').innerHTML=r.deliverables.map(d=>'<div class="card"><b>v'+esc(d.version)+'</b> — '+esc(d.status)+' — '+esc(d.review_status)+' — '+esc(d.created_at)+' — '+d.entry_count+' entradas — '+d.size_bytes+' bytes<br><small>ID: '+esc(d.id)+'<br>SHA-256: '+esc(d.sha256)+'</small><br>Tutoriais: '+(d.tutorials.map(t=>esc(t.kind)+': '+esc(t.title)).join('; ')||'nenhum')+'<br>'
     +((d.status==='draft'||d.status==='retired')&&d.review_status==='approved'?'<button data-act="activate" data-id="'+esc(d.id)+'" data-sha="'+esc(d.sha256)+'">Ativar</button> ':'')+(d.status!=='withdrawn'?'<button data-act="withdraw" data-id="'+esc(d.id)+'">Bloquear versao</button>':'')+'</div>').join('')||'<p>Nenhuma versao.</p>'}
  $('pzLoad').onclick=()=>{ $('pzPause').disabled=true; list().catch(e=>notice(e.message)); };
  $('pzProduct').oninput=()=>{ $('pzPause').disabled=true; $('pzStock').textContent='Carregue o produto novamente.'; $('pzList').textContent=''; };
  $('pzPause').onclick=async()=>{try{const product_id=pid();if(!confirm('Pausar novas vendas deste produto? O arquivo original e os registros de compras ficam guardados.'))return;await post('/admin/premium/stock/pause',{product_id,confirm:true});notice('Produto retirado do estoque.');await list()}catch(e){notice(e.message)}};
  $('pzSaveProfile').onclick=async()=>{try{await post('/admin/premium/profile',{product_id:pid(),delivery_type:$('pzType').value,differences:$('pzDiff').value});notice('Perfil salvo.');await list()}catch(e){notice(e.message)}};
  $('pzUpload').onclick=async()=>{try{const f=$('pzFile').files[0];if(!f)throw Error('Selecione o ZIP');const form=new FormData();form.append('file',f);form.append('product_id',pid());form.append('version',$('pzVersion').value.trim());form.append('notes',$('pzNotes').value);const r=await api('/admin/premium/deliverables',{method:'POST',body:form});notice('Rascunho criado. SHA-256: '+r.sha256);await list()}catch(e){notice(e.message)}};
  $('pzAddTut').onclick=async()=>{try{await post('/admin/premium/tutorials',{deliverable_id:$('pzDeliv').value.trim(),kind:$('pzKind').value,title:$('pzTitle').value,body:$('pzBody').value});notice('Tutorial salvo.');await list()}catch(e){notice(e.message)}};
  $('pzList').onclick=async e=>{const b=e.target.closest('button[data-act]');if(!b)return;try{
   if(b.dataset.act==='activate'){if(!confirm('Ativar esta versao? Confira o SHA-256:\n'+b.dataset.sha+'\nCompradores anteriores mantem a versao que ja receberam.'))return;await post('/admin/premium/deliverables/'+b.dataset.id+'/activate',{confirm:true,sha256:b.dataset.sha});notice('Versao ativada.')}
   else{if(!confirm('Bloquear esta versao? Isso impede downloads inclusive de compras anteriores. Para apenas pausar vendas, use Retirar do estoque.'))return;await post('/admin/premium/deliverables/'+b.dataset.id+'/withdraw',{confirm:true});notice('Versao retirada.')}
   await list()}catch(err){notice(err.message)}};
 };
})();
