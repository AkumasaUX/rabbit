/* RABBITAHEAD V69.6: fluxo de compra de arquivos ZIP, sem Studio para novas compras. */
(()=>{
 'use strict';
 const checkout=R.checkout, pay=A.pay, oldProduct=R.product;
 const legacy=p=>!!p?.factory_enabled;
 const blocked=()=>notice(new Error('Este produto ainda usa o formato hospedado. A compra em ZIP estará disponível após a configuração do arquivo pelo administrador.'));
 const add=id=>{const p=gp(id);if(!p?.a){notice(new Error('Produto indisponível'));return false;}if(legacy(p)){blocked();return false;}if(!S.cart.some(c=>c.id===id))S.cart.push({id,q:1});return true;};
 A.add=id=>{if(add(id)){render();toast('Produto adicionado ao carrinho');}};
 A.buy=id=>{if(add(id)){cm();go('cart');}};
 // A demonstração existente de imagens continua acessível, sem editor interativo.
 A.demo=id=>{const p=gp(id);if(p?.a)dem(p.id);else unavailable();};
 A.factoryOpen=()=>blocked();
 R.product=(id,k)=>{let html=oldProduct(id,k);if(!legacy(gp(id)))return html;return html.replace(/<button class="btn w" data-a=buy:[^>]+>[^]*?<\/button>/, '<button class="btn w" disabled>ZIP em preparação</button><p style="color:var(--mut);margin-top:8px">Este modelo ainda está configurado para entrega hospedada.</p>');};
 const hasLegacy=()=>S.cart.some(c=>legacy(gp(c.id)));
 R.checkout=()=>hasLegacy()?shell(`<div class="ct"><div class="cd ctr"><h2>Revise seu carrinho</h2><p>Há um modelo hospedado que ainda não está disponível para compra em ZIP.</p><p style="margin-top:15px"><a class="btn" data-go=cart>Voltar ao carrinho</a></p>${S.u&&pending()?.result?'<p><a class="btn o" data-go=pending>Retomar pagamento anterior</a></p>':''}</div></div>`):checkout();
 A.pay=()=>{if(hasLegacy()){blocked();return;}return pay();};
 // Mantem a tela Pix original da loja, com seus handlers e sessao existentes.
})();
