const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('Appearance restores independent preferences and rejects invalid themes',()=>{
 const store=new Map(),doc={documentElement:{dataset:{}},querySelector:()=>({})},win={};
 new Function('window','document','localStorage',read('js/appearance.js'))(win,doc,{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)});
 const a=win.LMAppearance;
 assert.equal(a.current(),'graphite');a.setAccount('A');assert.ok(a.select('night'));assert.equal(doc.documentElement.dataset.lmTheme,'night');
 a.setAccount('B');assert.equal(a.current(),'graphite');a.select('rose');
 a.setAccount('A');assert.equal(a.current(),'night');a.setAccount(null);assert.equal(a.current(),'graphite');assert.equal(a.select('sage'),false);
 a.setAccount('B');assert.equal(a.current(),'rose');assert.equal(a.select('invalid'),false);assert.equal(a.current(),'rose');
});
test('Six palettes and appearance assets are integrated in PWA',()=>{
 const css=read('appearance.css'),html=read('index.html'),sw=read('service-worker.js');
 for(const id of ['graphite','navy','sage','rose','champagne','night']) assert.ok(css.includes('data-lm-theme="'+id+'"'));
 for(const file of ['appearance.css?v=1.6.30','js/appearance.js?v=1.6.30']) assert.ok(html.includes(file)&&sw.includes(file));
 new Function(read('app.js'));new Function(sw);
});
