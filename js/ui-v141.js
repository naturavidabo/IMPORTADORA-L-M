/* L&M Importadora V1.4.1 · Pulido de experiencia e iconografía */
(()=>{
const icons={
 home:'<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M9.5 20v-5.5h5V20"/></svg>',
 box:'<svg viewBox="0 0 24 24"><path d="m4 7 8-4 8 4-8 4-8-4Z"/><path d="M4 7v10l8 4 8-4V7"/><path d="M12 11v10"/></svg>',
 cart:'<svg viewBox="0 0 24 24"><path d="M3 4h2l2.2 10.1a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 1.9-1.4L21 8H6"/><circle cx="10" cy="19" r="1.4"/><circle cx="18" cy="19" r="1.4"/></svg>',
 import:'<svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 18v2h14v-2"/></svg>',
 catalog:'<svg viewBox="0 0 24 24"><path d="M5 4.5h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3V4.5Z"/><path d="M8 20a3 3 0 0 1 0-6h11"/><path d="M9 8h6"/></svg>',
 settings:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19 13.5v-3l-2-.7a7.4 7.4 0 0 0-.7-1.7l.9-1.9-2.1-2.1-1.9.9a7.4 7.4 0 0 0-1.7-.7L10.5 2h-3l-.7 2a7.4 7.4 0 0 0-1.7.7l-1.9-.9-2.1 2.1.9 1.9a7.4 7.4 0 0 0-.7 1.7L0 10.5v3l2 .7c.2.6.4 1.2.7 1.7l-.9 1.9 2.1 2.1 1.9-.9c.5.3 1.1.5 1.7.7l.7 2h3l.7-2c.6-.2 1.2-.4 1.7-.7l1.9.9 2.1-2.1-.9-1.9c.3-.5.5-1.1.7-1.7l2-.7Z" transform="translate(2 0) scale(.83)"/></svg>',
 network:'<svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="2.5"/><circle cx="6" cy="17" r="2.5"/><circle cx="18" cy="17" r="2.5"/><path d="m10.7 8.2-3.3 6.3M13.3 8.2l3.3 6.3M8.5 17h7"/></svg>',
 more:'<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>'
};
const navMap={Vender:'cart',Inventario:'box','Más':'more'};

function decorateNav(){
 document.querySelectorAll('nav button').forEach(btn=>{
   if(btn.dataset.lmIcon==='1')return;
   const label=btn.lastElementChild?.textContent?.trim();
   if(!label||!navMap[label])return;
   btn.innerHTML=`<span class="lmNavIcon" aria-hidden="true">${icons[navMap[label]]}</span><span>${label}</span>`;
   btn.dataset.lmIcon='1';
   btn.setAttribute('aria-label',label);
 });
 const net=document.getElementById('lmNetworkBtn');
 if(net&&!net.dataset.lmIcon){net.innerHTML=`<span class="lmNavIcon">${icons.network}</span><span>Red L&M</span>`;net.dataset.lmIcon='1'}
}

function decoratePlaceholders(){
 document.querySelectorAll('.thumb,.netThumb').forEach(el=>{
   if(el.querySelector('img')||el.dataset.lmEmpty==='1')return;
   const txt=(el.textContent||'').trim();
   if(txt==='📦'||txt===''){el.innerHTML=icons.box;el.classList.add('lmEmptyThumb');el.dataset.lmEmpty='1'}
 });
}

let scheduled=false;
function enhance(){scheduled=false;decorateNav();decoratePlaceholders()}
function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(enhance)}
new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
window.addEventListener('DOMContentLoaded',schedule);setTimeout(schedule,400);setTimeout(schedule,1200);
document.getElementById('lmFab')?.remove();
})();
