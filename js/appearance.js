/* Per-account appearance, no business data or auth claims in local storage. */
(()=>{
 'use strict';
 const themes=[
 {id:'graphite',label:'Grafito · titanio',desc:'Neutro y ejecutivo',colors:['#eef1f4','#ffffff','#34485f']},
 {id:'navy',label:'Azul petróleo',desc:'Tecnología y comercio',colors:['#eaf1f7','#ffffff','#164f79']},
 {id:'sage',label:'Verde salvia',desc:'Natural y equilibrado',colors:['#edf3ef','#ffffff','#35634a']},
 {id:'rose',label:'Rosa cuarzo',desc:'Suave y contemporáneo',colors:['#f7eff3','#fffafd','#86516e']},
 {id:'champagne',label:'Champán · oro',desc:'Clásico y elegante',colors:['#fbf3e2','#fffdf8','#e5be64']},
 {id:'night',label:'Obsidiana',desc:'Oscuro y futurista',colors:['#0e1521','#182231','#84c9e8']}
 ];
 const valid=id=>themes.some(t=>t.id===id);
 let owner=null,current='graphite',saved=true;
 function apply(id){
  current=valid(id)?id:'graphite';
  document.documentElement.dataset.lmTheme=current;
  const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=themes.find(t=>t.id===current).colors[1];
 }
 function key(){return 'lm.appearance.v1:'+owner}
 function setAccount(id){
  const next=typeof id==='string'&&id?id:null;if(next===owner)return;
  owner=next;let value=null;saved=true;
  if(owner)try{value=localStorage.getItem(key())}catch{saved=false}
  apply(value);
 }
 function select(id){
  if(!owner||!valid(id))return false;
  apply(id);saved=true;try{localStorage.setItem(key(),current)}catch{saved=false}
  return true;
 }
 function render(container){
  if(!container||!owner)return;
  container.replaceChildren();
  const grid=document.createElement('div');grid.className='lm-theme-grid';grid.setAttribute('role','group');grid.setAttribute('aria-label','Tema visual');
  const status=document.createElement('p');status.className='lm-theme-current';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const refresh=()=>{for(const b of grid.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.theme===current));status.textContent='Tema activo: '+themes.find(t=>t.id===current).label+(saved?' · Guardado en este dispositivo':' · No se pudo guardar en el dispositivo')};
  for(const t of themes){
   const b=document.createElement('button');b.type='button';b.className='lm-theme-option';b.dataset.theme=t.id;
   const swatch=document.createElement('span');swatch.className='lm-theme-swatches';swatch.setAttribute('aria-hidden','true');
   for(const color of t.colors){const s=document.createElement('span');s.style.backgroundColor=color;swatch.append(s)}
   const title=document.createElement('b');title.textContent=t.label;const desc=document.createElement('small');desc.textContent=t.desc;
   b.append(swatch,title,desc);b.addEventListener('click',()=>{select(t.id);refresh()});grid.append(b);
  }
  container.append(grid,status);refresh();
 }
 window.LMAppearance={setAccount,select,render,current:()=>current};
 apply('graphite');
})();
