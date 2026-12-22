/* L&M: catálogo público armado a partir de las fichas de la sucursal. */
let lmCatalogBusy=false;
const lmPdfMoney=n=>'Bs '+Number(n).toFixed(2);
function lmCatalogRows(mode){
  if(!branchId())return [];
  const byGroup=new Map();
  for(const p of state.products){
    const d=state.inventory.find(i=>i.product_id===p.id&&i.branch_id===branchId());
    if(!d||d.lm_archived||d.catalog_included===false||Number(d.stock)<=0||p.catalog_visible===false)continue;
    const price=Number(mode==='wholesale'?d.wholesale_price:d.price);
    if(mode!=='none'&&price<=0)continue;
    const description=[p.description,d.lm_specs,d.lm_contents,d.lm_differences].map(v=>typeof v==='string'?v.trim():'').filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join('\n\n');
    const key=JSON.stringify([lmVariantKey(p),mode==='none'?null:price,mode==='wholesale'?Number(d.lm_wholesale_min||1):null]);
    const photos=imgs(p.id).slice(0,3);
    if(!byGroup.has(key))byGroup.set(key,{name:p.name,variant:[],description:[],photos:[],price:mode==='none'?null:price,minimum:mode==='wholesale'?Number(d.lm_wholesale_min||1):null,brand:p.brand,model:p.model,category:p.category});
    const g=byGroup.get(key),color=p.variant||'Estándar';
    if(!g.variant.includes(color))g.variant.push(color);
    if(description&&!g.description.some(v=>v.text===description))g.description.push({color,text:description});
    if(!g.photos.length&&photos.length){g.photos=photos;g.photoVariant=color;}
  }
  return [...byGroup.values()].map(g=>({...g,variant:g.variant.join(' · '),description:g.description.length===1?g.description[0].text:g.description.map(v=>v.color+':\n'+v.text).join('\n\n')}));
}
async function lmCatalogImage(src){
  try{
    const url=new URL(src);
    const allowed=new URL(window.LM_CONFIG.SUPABASE_URL);
    if(url.origin!==allowed.origin||!['/storage/v1/object/public/product-images/','/storage/v1/object/sign/product-images/'].some(prefix=>url.pathname.startsWith(prefix)))return null;
    const response=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(7500)});
    if(!response.ok)return null;
    const blob=await response.blob();
    if(blob.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(blob.type))return null;
    const bitmap=await createImageBitmap(blob);
    try{
      const scale=Math.min(1,720/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext('2d');if(!ctx)return null;
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      return {data:canvas.toDataURL('image/jpeg',.83),width:canvas.width,height:canvas.height};
    }finally{bitmap.close()}
  }catch{return null}
}
async function buildCatalogPDF(){
  if(lmCatalogBusy)return null;
  const PDF=window.jspdf?.jsPDF;
  const mode=['retail','wholesale','none'].includes(state.catalogPriceMode)?state.catalogPriceMode:'retail';
  const products=lmCatalogRows(mode), place=branch();
  if(!PDF||!products.length){toast('No hay productos disponibles para ese catálogo o no cargó el generador.','error');return null}
  lmCatalogBusy=true;
  try{
    const doc=new PDF({unit:'pt',format:'a4'}),w=doc.internal.pageSize.getWidth(),h=doc.internal.pageSize.getHeight();
    const day=new Intl.DateTimeFormat('es-BO',{timeZone:'America/La_Paz'}).format(new Date());
    let page=0,y;
    function header(){
      if(page++)doc.addPage();
      doc.setFillColor(20,31,27);doc.rect(0,0,w,84,'F');
      doc.setTextColor(233,210,147);doc.setFont('helvetica','bold');doc.setFontSize(20);doc.text('L&M IMPORTADORA',38,38);
      doc.setTextColor(255,255,255);doc.setFontSize(10);doc.text('CATÁLOGO · '+place,38,61);
      doc.text(day,w-38,61,{align:'right'});
      doc.setTextColor(90,100,94);doc.setFontSize(8);doc.text('Consulta disponibilidad y condiciones. · '+page,38,h-26);
      doc.setTextColor(20,31,27);y=108;
    }
    function section(label,value){
      if(!value)return;
      doc.setFont('helvetica','normal');doc.setFontSize(10.5);
      const lines=String(value).replace(/\r\n?/g,'\n').split('\n').flatMap(line=>line?doc.splitTextToSize(line,w-76):['']);
      if(y+18>h-50)header();
      doc.setFont('helvetica','bold');doc.setFontSize(11);doc.text(label,38,y);y+=17;
      for(const line of lines){
        if(y>h-50)header();
        doc.setFont('helvetica','normal');doc.setFontSize(10.5);doc.text(line,38,y);y+=14;
      }
      y+=10;
    }
    let omitted=0;
    for(const p of products){
      header();
      const images=await Promise.all(p.photos.map(lmCatalogImage));omitted+=images.filter(x=>!x).length;
      const usable=images.filter(Boolean);
      const photo=(im,x,top,boxW,boxH)=>{
        const scale=Math.min(boxW/im.width,boxH/im.height),dw=im.width*scale,dh=im.height*scale;
        doc.addImage(im.data,'JPEG',x+(boxW-dw)/2,top+(boxH-dh)/2,dw,dh,undefined,'FAST');
      };
      if(usable.length){
        doc.setFillColor(249,248,244);doc.roundedRect(38,y,w-76,340,8,8,'F');
        photo(usable[0],50,y+8,w-100,324);y+=363;
        if(usable.length>1){const box=(w-88)/2;usable.slice(1,3).forEach((im,i)=>photo(im,38+i*(box+12),y,box,76));y+=90}
      }
      doc.setFont('helvetica','bold');doc.setFontSize(18);
      for(const line of doc.splitTextToSize(String(p.name||'Producto').slice(0,140),w-76)){
        if(y>h-50)header();doc.setFont('helvetica','bold');doc.setFontSize(18);doc.text(line,38,y);y+=22;
      }
      section('Colores disponibles',p.variant||'Estándar');
      if(p.photoVariant&&p.variant.includes(' · '))section('Foto de referencia',p.photoVariant);
      if(p.price!==null)section(mode==='wholesale'?'Precio mayorista':'Precio al detalle',lmPdfMoney(p.price)+(p.minimum?' por unidad · mínimo '+p.minimum+' unidades':' por unidad'));
      if(p.brand)section('Marca',p.brand);
      section('Descripción',p.description);
    }
    if(omitted)toast('Se generó el catálogo sin '+omitted+' foto(s) que no cargaron.','error');
    return {blob:doc.output('blob'),name:'Catalogo-LM-'+new Date().toISOString().slice(0,10)+'.pdf'};
  }catch(e){toast('No se pudo generar el catálogo.','error');return null}
  finally{lmCatalogBusy=false}
}
function lmDownloadCatalog(c){
  const url=URL.createObjectURL(c.blob),a=document.createElement('a');
  a.href=url;a.download=c.name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function lmCatalogSharePayload(c){
  const file=new File([c.blob],c.name,{type:'application/pdf'});
  return {files:[file],title:'Catálogo L&M Importadora'};
}
function lmCanShareCatalog(payload){
  try{return typeof navigator.share==='function'&&navigator.canShare?.(payload)===true}catch{return false}
}
async function generateCatalogPDF(){
  const owner=state.user?.id, scope=branchId(), c=await buildCatalogPDF();
  if(!c||state.user?.id!==owner||branchId()!==scope||state.view!=='Catálogo')return;
  const modal=document.getElementById('modal');
  if(!modal)return;
  const payload=lmCatalogSharePayload(c);
  modal.innerHTML='<div class="modalback"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="lmCatalogReadyTitle"><div class="modalhead"><h3 id="lmCatalogReadyTitle">Catálogo PDF listo</h3><button type="button" class="close" id="lmCatalogClose" aria-label="Cerrar">×</button></div><p id="lmCatalogName"></p><p id="lmCatalogHelp" aria-live="polite">Elige una app para compartir el archivo, o descárgalo.</p><div class="heroActions"><button type="button" class="btn primary" id="lmCatalogShare">Compartir PDF</button><button type="button" class="btn secondary" id="lmCatalogDownload">Descargar PDF</button></div></div></div>';
  const get=id=>modal.querySelector('#'+id);
  get('lmCatalogName').textContent=c.name;
  const help=get('lmCatalogHelp'),share=get('lmCatalogShare');
  get('lmCatalogClose').onclick=()=>closeModal();
  const stillCurrent=()=>state.user?.id===owner&&branchId()===scope;
  get('lmCatalogDownload').onclick=()=>{if(stillCurrent())lmDownloadCatalog(c);};
  if(!lmCanShareCatalog(payload))help.textContent='Este navegador no comparte archivos directamente. Descargar te permite adjuntarlo en cualquier app.';
  share.onclick=()=>{
    if(!stillCurrent())return;
    if(!lmCanShareCatalog(payload)){lmDownloadCatalog(c);return}
    // Llamar en el clic, antes de esperar o regenerar: conserva el permiso de interacción del navegador.
    try{Promise.resolve(navigator.share(payload)).catch(error=>{
      if(error?.name!=='AbortError')help.textContent='No se abrió el menú para compartir. Puedes descargar el mismo PDF y adjuntarlo.';
    })}catch{help.textContent='No se abrió el menú para compartir. Puedes descargar el mismo PDF y adjuntarlo.'}
  };
  share.focus();
}
Object.assign(window,{generateCatalogPDF});
