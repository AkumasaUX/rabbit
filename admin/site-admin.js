$('siteBtn').onclick=()=>run(async()=>{
 selectNav('siteBtn');$('pageTitle').textContent='Editar site';
 const cfg=await api('/admin/site'), products=(await api('/admin/products')).products;
 const root=$('content');root.replaceChildren();
 const layout=document.createElement('div');layout.className='editor-workspace';root.append(layout);
 const panel=document.createElement('section');panel.className='editor-controls';layout.append(panel);
 panel.innerHTML='<h3>Personalizar loja</h3><p class="section-note">Escolha uma seção ou busque qualquer palavra. Textos iguais compartilham a mesma edição. Os nomes e descrições de produtos continuam em Produtos. A prévia acompanha as alterações; somente Publicar altera a loja.</p><input type="search" placeholder="Buscar texto ou campo…" aria-label="Buscar campo"><div class="editor-tabs"></div><div class="editor-fields"></div><div class="editor-actions"></div>';
 const search=panel.querySelector('input'),tabs=panel.querySelector('.editor-tabs'),body=panel.querySelector('.editor-fields'),actions=panel.querySelector('.editor-actions');
 const groups={
 "Cabeçalho e categorias": [
  "Início",
  "Privacy",
  "OnlyFans",
  "Fotomodel",
  "Packs",
  "Pack",
  "Lançamentos",
  "Contas",
  "Buscar",
  "Entrar",
  "Cadastrar",
  "Minha Conta",
  "Meus Produtos",
  "Suporte"
 ],
 "Página inicial": [
  "MARKETPLACE PREMIUM",
  "Index Profissionais",
  "para Privacy, OnlyFans",
  "e Fotomodel",
  "Templates de alta conversão, prontos para usar, personalizar e escalar seus resultados.",
  "Explorar Templates",
  "Ver Demonstração",
  "Templates em",
  "Destaque",
  "Ver todos →",
  "Estoque de",
  "Entrega imediata",
  "Após a confirmação",
  "Suporte dedicado",
  "Pronto para te ajudar"
 ],
 "Benefícios": [
  "Entrega Imediata",
  "Download automático",
  "Arquivos Completos",
  "HTML, CSS, JS e imagens",
  "Alta Conversão",
  "Templates digitais",
  "Fácil Personalização",
  "Edite e publique em minutos"
 ],
 "Catálogo e botões": [
  "Catálogo de",
  "Index",
  "Todos os Index",
  "Faixa de preço",
  "Todos",
  "Até R$ 30",
  "R$ 30 a R$ 50",
  "Acima de R$ 50",
  "Estilo",
  "Clássico",
  "Moderno",
  "Premium",
  "Dark",
  "Minimalista",
  "Ordenar por",
  "Menor preço",
  "Maior preço",
  "Ordem alfabética",
  "Nenhum Index com esses filtros.",
  "Nenhum produto encontrado. Tente “index” ou “presell”.",
  "Demo",
  "Comprar",
  "Comprar Agora",
  "Favoritar",
  "Remover dos favoritos"
 ],
 "Página do produto": [
  "Design responsivo (Mobile e Desktop)",
  "Código limpo e organizado",
  "Pronto para editar e subir (pasta ZIP completa)",
  "O que você",
  "receberá?",
  "Página HTML completa",
  "Arquivos CSS",
  "Arquivos JavaScript",
  "Pasta de imagens",
  "Recursos gráficos",
  "Instruções de personalização",
  "Tutorial de hospedagem",
  "Arquivo ZIP completo",
  "Compatível com celular e computador. Personalize no editor da RabbitAhead ou direto nos arquivos. Template independente, sem vínculo oficial com outras plataformas."
 ],
 "Carrinho e checkout": [
  "Meu Carrinho",
  "Revise seus itens antes de finalizar a compra.",
  "Seu carrinho está vazio",
  "Escolha um modelo no catálogo para começar.",
  "Explorar Index",
  "← Continuar comprando",
  "Cupom de desconto",
  "Cupons indisponíveis",
  "Aplicar",
  "Resumo do Pedido",
  "Subtotal",
  "Desconto",
  "Descontos",
  "Total",
  "Finalizar Compra",
  "Seus Dados",
  "Forma de Pagamento",
  "Pagamento instantâneo via Pix",
  "Gerar Pagamento PIX",
  "Resumo",
  "Nome completo",
  "E-mail",
  "WhatsApp (opcional)",
  "Voltar ao carrinho"
 ],
 "Login e cadastro": [
  "Bem-vindo de volta!",
  "Acesse sua conta e continue escalando com a RabbitAhead.",
  "Entrar na sua conta",
  "Manter conectado",
  "Esqueci a senha?",
  "ou",
  "Cadastrar nova conta",
  "Entre com sua conta cadastrada.",
  "Crie sua conta",
  "Acesse modelos exclusivos, compre e seus Index na hora.",
  "Acesso à biblioteca",
  "Atualizações",
  "Cadastrar na RabbitAhead",
  "Senha",
  "Telefone / WhatsApp (opcional)",
  "Concordo com os Termos de Uso e Política de Privacidade"
 ],
 "Área do cliente": [
  "Cliente",
  "Dashboard",
  "Meus Index e Produtos",
  "Meus Index hospedados",
  "Meus Pedidos",
  "Minhas Contas",
  "Favoritos",
  "Sair",
  "Acompanhe suas compras, downloads e novidades.",
  "Historico permanente. ZIP comum disponivel durante 24 horas apos pagamento confirmado.",
  "Buscar produto...",
  "Nenhum produto encontrado.",
  "Historico de compras de Index, inclusive depois do prazo de download.",
  "Nenhum pedido registrado.",
  "Modelos que você salvou.",
  "Você ainda não favoritou nada.",
  "Seus dados (demonstrativos).",
  "Nome",
  "Salvar alterações",
  "Baixar Arquivos",
  "Arquivo indisponível"
 ],
 "Suporte e rodapé": [
  "Central de suporte",
  "Perguntas frequentes e contato.",
  "Como recebo meu Index?",
  "Após a aprovação do pagamento, o ZIP completo fica disponível na biblioteca para baixar.",
  "Como instalo?",
  "Extraia o ZIP e envie os arquivos para a sua hospedagem.",
  "Posso editar os arquivos?",
  "Sim. O código é limpo e pronto para personalizar.",
  "Como funcionam as atualizações?",
  "Novas versões aparecem em Atualizações e podem ser baixadas sem custo.",
  "Falar com o suporte",
  "Enviar mensagem",
  "Descreva sua dúvida",
  "RABBITAHEAD.",
  "Painel admin",
  "Voltar ao início"
 ],
 "Organização da home": [],
 "Marca e imagens": [],
 "Demonstrações": [],
 "Outros textos": []
};
 const fields=[];let selected='Página inicial',dirty=false,view;
 function field(section,g,k,label,value){const wrap=document.createElement('div');wrap.className='editor-field';const l=document.createElement('label'),x=document.createElement(g==='texts'?'textarea':'input');x.id='editor-field-'+fields.length;l.htmlFor=x.id;l.textContent=label;x.value=value??'';if(g==='texts'){x.rows=2;x.maxLength=2000;}else{x.type='url';x.placeholder='https://…';}wrap.append(l,x);if(g==='texts'&&k!== '__rh_home_order'){const reset=document.createElement('button');reset.type='button';reset.textContent='Restaurar texto original';reset.style.cssText='font-size:11px;padding:4px 8px;margin-top:4px';reset.onclick=()=>{x.value=k;x.dispatchEvent(new Event('input',{bubbles:true}));};wrap.append(reset);}body.append(wrap);fields.push({section,g,k,x,wrap,label});x.addEventListener('input',()=>{dirty=true;status.textContent='Alterações não publicadas';});}
 // Layout metadata stored in the existing site settings, not in checkout.
 const orderKey='__rh_home_order';
 const sectionLabels={templates:'Templates em destaque',stock:'Estoque de contas'};
 const defaultOrder=['templates','stock'];
 let sectionOrder;try{sectionOrder=JSON.parse(cfg.texts?.[orderKey]||'null')}catch{}
 sectionOrder=Array.isArray(sectionOrder)?[...new Set(sectionOrder.filter(v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,39}$/.test(v)))]:[];
 for(const id of defaultOrder)if(!sectionOrder.includes(id))sectionOrder.push(id);
 field('Organização da home','texts',orderKey,'Ordem das seções da página inicial',JSON.stringify(sectionOrder));
 const orderField=fields[fields.length-1];orderField.x.hidden=true;
 const controls=document.createElement('div');orderField.wrap.append(controls);
 const help=document.createElement('p');help.className='section-note';help.textContent='Use as setas para mudar a ordem. A área de destaque principal e o rodapé não mudam.';controls.append(help);
 const rows=document.createElement('div');controls.append(rows);
 function updateOrder(){rows.replaceChildren();sectionOrder.forEach((id,i)=>{const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:8px;margin:8px 0';const label=document.createElement('span');label.style.flex='1';label.textContent=(i+1)+'. '+(sectionLabels[id]||id);row.append(label);for(const [step,caption] of [[-1,'↑'],[1,'↓']]){const b=document.createElement('button');b.type='button';b.textContent=caption;b.setAttribute('aria-label',(step<0?'Subir ':'Descer ')+(sectionLabels[id]||id));b.disabled=i+step<0||i+step>=sectionOrder.length;b.onclick=()=>{[sectionOrder[i],sectionOrder[i+step]]=[sectionOrder[i+step],sectionOrder[i]];orderField.x.value=JSON.stringify(sectionOrder);orderField.x.dispatchEvent(new Event('input',{bubbles:true}));updateOrder()};row.append(b)}rows.append(row)})}
 updateOrder();
 const known=new Set([orderKey]);for(const [section,keys] of Object.entries(groups))for(const k of keys){if(known.has(k))continue;known.add(k);field(section,'texts',k,k,cfg.texts?.[k]??k)}
 for(const k of Object.keys(cfg.texts||{}))if(!known.has(k))field('Outros textos','texts',k,k,cfg.texts[k]);
 for(const [k,label] of Object.entries({logo:'Logo',mascot:'Mascote',background:'Imagem de fundo'}))field('Marca e imagens','images',k,label,cfg.images?.[k]);
 for(const p of products)field('Demonstrações','demos',p.id,p.name,cfg.demos?.[p.id]);
 const empty=document.createElement('p');empty.textContent='Nenhum campo encontrado nesta seção.';body.append(empty);
 function filter(){const q=search.value.trim().toLocaleLowerCase('pt-BR');let count=0;for(const f of fields){const show=q?(`${f.label} ${f.x.value}`.toLocaleLowerCase('pt-BR').includes(q)):f.section===selected;f.wrap.hidden=!show;if(show)count++}empty.hidden=!!count;for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.textContent===selected));}
 for(const section of Object.keys(groups)){const b=document.createElement('button');b.type='button';b.textContent=section;b.onclick=()=>{selected=section;search.value='';filter();if(view){view.page.value=({'Catálogo e botões':'catalog','Página do produto':'product','Demonstrações':'product','Carrinho e checkout':'cart','Login e cadastro':'login','Área do cliente':'delivery','Suporte e rodapé':'support'})[section]||'home';view.refresh();}};tabs.append(b)}search.oninput=filter;
 const status=document.createElement('p');status.className='editor-status';status.textContent='Nenhuma alteração pendente';actions.append(status);
 const read=()=>{const config={texts:Object.assign(Object.create(null),cfg.texts),images:Object.assign(Object.create(null),cfg.images),demos:Object.assign(Object.create(null),cfg.demos)};for(const f of fields){if(f.g==='texts'&&f.k!=='__rh_home_order'&&f.x.value===f.k)delete config.texts[f.k];else config[f.g][f.k]=f.x.value;}return config;};
 const add=document.createElement('button');add.textContent='+ Outro texto';add.onclick=()=>{const k=prompt('Texto original exatamente como aparece na loja');if(!k||k.length>500||k.startsWith('__rh_'))return;if(fields.some(f=>f.g==='texts'&&f.k===k)){search.value=k;filter();return;}field('Outros textos','texts',k,k,k);selected='Outros textos';search.value='';filter();dirty=true;status.textContent='Alterações não publicadas';};actions.append(add);
 actions.append(action('Publicar alterações',async()=>{if(!confirm('Publicar estas alterações na loja pública?'))return;await api('/admin/site',{method:'PUT',body:JSON.stringify(read())});dirty=false;status.textContent='Alterações publicadas';notice('Alterações publicadas. Atualize a loja.');}));
 actions.append(action('Ocultar produto de teste',async()=>{const p=products.find(p=>p.id==='fb34b153-fa3c-474e-8127-434cb2d7d088');if(!p)throw Error('Produto de teste não encontrado');if(!confirm('Desativar '+p.name+'? Compras anteriores serão preservadas.'))return;await api('/admin/products/'+p.id,{method:'PATCH',body:JSON.stringify({active:false})});p.active=false;view.refresh();notice('Produto de teste desativado.');}));
 view=window.rabbitPreviewMount(layout,async()=>({config:read(),products:products.filter(p=>p.active)}));filter();
});
