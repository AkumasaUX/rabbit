// V6.5.0 - entrega ZIP premium no lado do cliente. Textos vindos do servidor sao sempre escapados.
(()=>{
 const oldProduct=R.product,oldLib=R.lib;
 const box=html=>{const d=document.createElement('div');d.className='cd';d.id='premiumBox';d.style.margin='16px auto';d.style.maxWidth='900px';d.innerHTML=html;return d};
 const libraryError=()=>{if(S.pg[0]!=='lib'||!token||document.getElementById('premiumBox'))return;const host=document.getElementById('ll');if(host)host.insertAdjacentElement('afterend',box('<h3>Meus Index em ZIP premium</h3><p>Nao foi possivel consultar suas entregas. Atualize a pagina ou entre em contato com o suporte. Nao realize outro pagamento.</p>'));};
 const note=t=>String(t||'').split('\n').map(l=>safe(l)).join('<br>');
 R.product=(id,k)=>{const html=oldProduct(id,k);setTimeout(async()=>{try{if(S.pg[0]!=='product'||S.pg[1]!==id)return;
   const r=await fetch(API+'/premium/info/'+encodeURIComponent(id));if(!r.ok)return;const d=await r.json();if(d.delivery_type!=='premium_zip')return;
   const host=document.querySelector('#app .pd');if(!host||document.getElementById('premiumBox'))return;
   host.insertAdjacentElement('afterend',box('<h3>Entrega: arquivo ZIP premium</h3><p>Voce recebe um arquivo para download, diferente da amostra publica. Diferencas e limitacoes:</p><p>'+note(d.differences)+'</p><p><small>'+(d.available?'Versao atual do arquivo: '+safe(d.version)+'. Quem ja comprou mantem a versao que recebeu.':'Arquivo em revisao. A compra ainda nao esta disponivel.')+'</small></p>'))}catch{}},0);return html};
 R.lib=()=>{const html=oldLib();setTimeout(async()=>{try{if(S.pg[0]!=='lib'||!token)return;const session=token;
   const r=await fetch(API+'/premium/mine',{headers:{Authorization:'Bearer '+session}});if(S.pg[0]!=='lib'||token!==session)return;if(!r.ok){libraryError();return;}const {items}=await r.json();if(S.pg[0]!=='lib'||token!==session)return;if(!Array.isArray(items)){libraryError();return;}
   const host=document.getElementById('ll');if(!host||!items.length||document.getElementById('premiumBox'))return;
   host.insertAdjacentElement('afterend',box('<h3>Meus Index em ZIP premium</h3>'+items.map(i=>'<div class="li"><div class="sp1"><b>'+safe(i.name)+'</b><br><small>'+(i.version?'Versao '+safe(i.version)+' · ':'')+(({ready:'Pronto para baixar',under_review:'Arquivo em revisao pelo administrador',awaiting_file:'Pagamento confirmado; aguardando o arquivo ser disponibilizado'})[i.status]||'Entrega indisponivel; contate o suporte')+'</small>'
     +(i.tutorials||[]).map(t=>'<details><summary>'+safe(t.title)+'</summary><p>'+note(t.body)+'</p></details>').join('')+'</div>'
     +'<button class="btn g s" data-a="premiumDl:'+safe(i.product_id)+'" '+(i.status==='ready'?'':'disabled')+'>'+(i.status==='ready'?'Baixar meu Index':'Indisponivel')+'</button></div>').join('')))}catch{libraryError()}},0);return html};
 A.premiumDl=id=>run(async()=>{const r=await fetch(API+'/premium/download/'+encodeURIComponent(id),{headers:{Authorization:'Bearer '+token}});
  if(!r.ok)throw Error(({401:'Sua sessao expirou. Entre novamente.',403:'Acesso negado a este arquivo.',404:'Arquivo indisponivel. Contate o suporte.',409:'Integridade do arquivo nao confirmada. Contate o suporte.',429:'Muitas tentativas. Aguarde antes de tentar novamente.',503:'Servico de entrega indisponivel. Tente novamente mais tarde.'})[r.status]||'Falha no download. Tente novamente ou contate o suporte. Nao realize outro pagamento.');
  const u=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=u;a.download='rabbitahead-premium-'+id+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)});
})();
