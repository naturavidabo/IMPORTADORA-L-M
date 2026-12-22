// Run: node --test tests/workspace-stock-receipt.test.cjs
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const extract=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
test('Syntax and app exports before asynchronous initialization',()=>{
 const win={supabase:{createClient:()=>({})},LM_CONFIG:{}},doc={getElementById:()=>({})};
 new Function('window','document',source.replace(/\ninit\(\);\s*$/,'\n'))(win,doc);
 assert.equal(typeof win.lmCreateWorkspace,'function');
 assert.equal(typeof win.lmToggleColorForm,'function');
});
test('Stock mode preserves draft quantities, total and visibility',()=>{
 const field={hidden:false,style:{}},stock={value:'12',disabled:false,closest:()=>field},check={checked:false},panel={hidden:false,style:{}},palette={hidden:false},entries=[],rows={dataset:{},querySelectorAll:()=>entries},notes=[];
 const makeRow=q=>{const input={value:String(q)};return{querySelector:()=>input}};
 const lookup={lmMultiColor:check,pstock:stock,lmColorRows:rows,lmColorPanel:panel,lmColorPalette:palette};
 const toggle=new Function('byId','num','lmAddColorRow','lmColorTotal','toast',extract('function lmToggleColorForm(','function lmToggleWholesale(')+';return lmToggleColorForm;')(id=>lookup[id],v=>Math.max(0,Number(v||0)),(c,q)=>entries.push(makeRow(q)),()=>{},m=>notes.push(m));
 check.checked=true;toggle();assert.equal(entries[0].querySelector().value,'12');assert.ok(stock.disabled&&field.hidden&&!panel.hidden);
 entries[0].querySelector().value='10';entries.push(makeRow(2));check.checked=false;toggle();assert.equal(stock.value,'12');assert.ok(!stock.disabled&&panel.hidden);
 check.checked=true;toggle();assert.deepEqual(entries.map(x=>x.querySelector().value),['10','2']);
 check.checked=false;toggle();stock.value='15';check.checked=true;toggle();assert.equal(notes.length,1);
});
test('PDF includes amounts and repeated headers when paginating (mock jsPDF)',()=>{
 let pages=1,current=1;const ops=[];
 class PDF{
 constructor(){this.internal={pageSize:{getWidth:()=>148,getHeight:()=>210}}}
 addPage(){current=++pages}getNumberOfPages(){return pages}setPage(i){current=i}
 splitTextToSize(v,w){return String(v).match(new RegExp('.{1,'+Math.max(1,Math.floor(w/1.8))+'}','g'))||['']}
 text(v,x,y){ops.push({v,x,y,page:current});assert.ok(y>=0&&y<=210)}
 rect(){}roundedRect(){}setFont(){}setFontSize(){}setFillColor(){}setTextColor(){}setDrawColor(){}line(){}
 }
 const pdf=new Function('window','toast','lmReceiptShort','lmSaleDate','money','lmPaymentNames',extract('function lmMakeReceiptPDF(','function openSaleReceipt(')+';return lmMakeReceiptPDF;')({jspdf:{jsPDF:PDF}},()=>{},()=> 'ABC123',()=> '22/12/26',n=>'Bs '+Number(n).toFixed(2),{qr:'QR'});
 pdf({id:'1',branch:'Santa Cruz',customer:'Cliente',payment:'qr',total:1000,discount:20,items:Array.from({length:40},(_,i)=>({label:'Producto número '+i+' - descripción extendida',quantity:2,price:12.5}))});
 assert.ok(pages>1);assert.ok(ops.filter(o=>o.v==='PRODUCTO').length>1);assert.ok(ops.some(o=>o.v==='Bs 1000.00'));assert.equal(ops.filter(o=>o.v==='Recibo comercial · No es factura fiscal').length,pages);
});
test('Only the configured Supabase public-object locator is accepted for signing',()=>{
 const fn=new Function('CFG',extract('function lmImageObjectPath(','async function loadImages(')+';return lmImageObjectPath;')({SUPABASE_URL:'https://example.supabase.co'});
 assert.equal(fn('https://example.supabase.co/storage/v1/object/public/product-images/user/product/photo.jpg'),'user/product/photo.jpg');
 assert.equal(fn('https://other.test/storage/v1/object/public/product-images/user/product/photo.jpg'),null);
 assert.equal(fn('https://example.supabase.co/other'),null);
});
