(()=>{const api='https://rabbitahead-api.marcianokaue4.workers.dev';let cfg={texts:{},images:{},demos:{}};const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);const originals=new WeakMap();function applyHomeOrder(){const pg=document.querySelector('#app .pg');if(!pg)return;const nodes=Array.from(pg.children).filter(el=>el.hasAttribute('data-rh-home-section'));if(nodes.length<2)return;let ids;try{ids=JSON.parse(cfg.texts?.__rh_home_order||'null')}catch{};if(!Array.isArray(ids))ids=['templates','stock'];const wanted=[...nodes].sort((a,b)=>{const rank=el=>{const i=ids.indexOf(el.dataset.rhHomeSection);return i<0?ids.length:i};return rank(a)-rank(b)});if(wanted.every((n,i)=>n===nodes[i]))return;const anchor=nodes[nodes.length-1].nextSibling;for(const node of wanted)pg.insertBefore(node,anchor);}function apply(){applyHomeOrder();const root=document.querySelector('#app');if(!root)return;const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){if(!n.parentElement||n.parentElement.closest('script,style,svg,textarea,[id=paystatus]'))continue;const old=originals.get(n)??n.nodeValue;originals.set(n,old);const k=old.trim();if(k&&own(cfg.texts,k)){const option=n.parentElement.closest('option');if(option&&!option.hasAttribute('value'))option.setAttribute('value',option.value);const v=old.replace(k,()=>cfg.texts[k]);if(n.nodeValue!==v)n.nodeValue=v;}}for(const el of root.querySelectorAll('[placeholder],[title],[aria-label]'))for(const attr of ['placeholder','title','aria-label']){if(!el.hasAttribute(attr))continue;const data='data-rh-original-'+attr;const k=el.getAttribute(data)??el.getAttribute(attr);el.setAttribute(data,k);if(own(cfg.texts,k)&&el.getAttribute(attr)!==cfg.texts[k])el.setAttribute(attr,cfg.texts[k]);}for(const [selector,key] of [['img.mk','mascot'],['.hd img','logo'],['img.plg','logo']])for(const el of root.querySelectorAll(selector)){{const old=el.dataset.siteOriginalSrc??el.getAttribute("src");el.dataset.siteOriginalSrc=old;const next=cfg.images[key]||old;if(next&&el.getAttribute("src")!==next)el.setAttribute("src",next);}}if(cfg.images.background)document.body.style.backgroundImage=`url(${JSON.stringify(cfg.images.background)})`;for(const el of root.querySelectorAll('[data-a^="demo:"]')){const id=el.dataset.a.slice(5);el.hidden=!cfg.demos[id];el.style.display=cfg.demos[id]?'':'none';}}
const original=A.demo;A.demo=id=>{const u=cfg.demos[id];if(u)window.open(u,'_blank','noopener,noreferrer');else toast('Demonstração indisponível');};new MutationObserver(apply).observe(document.querySelector('#app'),{childList:true,subtree:true});// Botão flutuante do WhatsApp: número/mensagem vêm do painel (Editar site > Suporte e rodapé).
// Sem número válido (8+ dígitos após limpar), o botão não aparece. Vive fora de #app: sobrevive à troca de página da SPA.
function renderWaButton(){
 const digits=String(cfg.texts?.support_whatsapp||'').replace(/\D/g,'');
 let btn=document.getElementById('rhWaBtn');
 if(digits.length<8){btn?.remove();return;}
 const msg=String(cfg.texts?.support_whatsapp_message||'Olá! Preciso de suporte.');
 const href='https://wa.me/'+digits+'?text='+encodeURIComponent(msg);
 if(!btn){
  btn=document.createElement('a');btn.id='rhWaBtn';btn.target='_blank';btn.rel='noopener noreferrer';
  btn.setAttribute('aria-label','Falar no WhatsApp');btn.title='Falar no WhatsApp';
  btn.style.cssText='position:fixed;right:16px;bottom:78px;z-index:55;width:96px;height:110px;'
   +'display:grid;place-items:end center;background:transparent;border:0;'
   +'filter:drop-shadow(0 6px 14px rgba(109,40,217,.42));transition:transform .15s;text-decoration:none';
  btn.onmouseenter=()=>{btn.style.transform='scale(1.05)'};btn.onmouseleave=()=>{btn.style.transform='scale(1)'};
  btn.innerHTML='';
  const img=document.createElement('img');
  img.src='wa-rabbit-icon.png?v=69.31';
  img.alt='';
  img.setAttribute('aria-hidden','true');
  img.decoding='async';
  img.loading='eager';
  img.style.cssText='display:block;width:96px;height:auto;max-height:110px;object-fit:contain;background:transparent';
  btn.appendChild(img);
  document.body.append(btn);
 }
 btn.href=href;
}
fetch(api+'/site/content',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(x=>{cfg=x;apply();renderWaButton()}).catch(()=>{apply();renderWaButton()});})();
