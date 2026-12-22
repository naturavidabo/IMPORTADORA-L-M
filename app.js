const CFG=window.LM_CONFIG||{};
const LM_RELEASE='1.6.35';
const db=window.supabase.createClient(CFG.SUPABASE_URL,CFG.SUPABASE_PUBLISHABLE_KEY);
const state={session:null,user:null,profile:null,branches:[],products:[],inventory:[],images:[],sales:[],imports:[],importItems:[],view:'Ventas',search:'',cart:{},modal:'',salePriceType:'retail',saleCustomer:'',saleBusy:false,saleCartOpen:false,saleProductsUnavailable:false,inventoryUnavailable:false,lotHistory:false,lotRemaining:{},lotBusy:false,catalogPriceMode:'retail',lastSaleReceipt:null};
const app=document.getElementById('app');
const money=n=>`Bs ${Number(n||0).toFixed(2)}`;
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const byId=id=>document.getElementById(id);
const num=v=>Math.max(0,Number(v||0));
const me=()=>state.profile;
const branch=()=>state.profile?.branches?.lm_workspace_label||state.profile?.branches?.name||'Sin espacio';
const branchId=()=>state.profile?.branch_id||null;
function inv(_b,id){return state.inventory.find(x=>x.product_id===id)||{stock:0,cost:0,cost_origin:0,logistics_cost:0,duty_cost:0,other_cost:0,price:0,wholesale_price:0,distributor_price:0,catalog_included:true}}
function imgs(id){const linked=new Set([id,...state.inventory.filter(d=>d.lm_merged_into===id).map(d=>d.product_id)]);return state.images.filter(x=>linked.has(x.product_id)).sort((a,b)=>a.sort_order-b.sort_order).map(x=>x.image_url)}
function primaryImg(p){return imgs(p.id)[0]||p.image_path||''}
function landed(d){return (num(d.cost_origin)+num(d.logistics_cost)+num(d.duty_cost)+num(d.other_cost))||num(d.cost)}
function lmHasCostBreakdown(d){return [d.logistics_cost,d.duty_cost,d.other_cost].some(x=>num(x)>0)}
function lmUnitCostValue(d){return String(Math.round((landed(d)||num(d.cost))*100)/100)}
function profitAt(price,d){return num(price)-landed(d)}
function marginAt(price,d){price=num(price);return price?profitAt(price,d)/price*100:0}
function stockValue(){return state.products.reduce((a,p)=>{const d=inv(branch(),p.id);return d.lm_archived?a:a+d.stock*landed(d)},0)}
function potentialProfit(){return state.products.reduce((a,p)=>{const d=inv(branch(),p.id);return d.lm_archived?a:a+d.stock*profitAt(d.price,d)},0)}
function activeProducts(){const q=state.search.trim().toLowerCase();return state.products.filter(p=>state.inventory.some(d=>d.product_id===p.id&&!d.lm_archived)&&(!q||[p.name,p.variant,p.code,p.description,p.category,p.brand,p.model].join(' ').toLowerCase().includes(q)))}
function toast(msg,type='ok'){let t=document.createElement('div');t.className=`toast ${type}`;t.textContent=msg;document.body.appendChild(t);setTimeout(()=>t.remove(),2800)}

async function init(){
 if(window.LM_RECOVERY?.active)render();
 else app.innerHTML='<main class="authWrap"><p class="notice" role="status">Comprobando sesión…</p></main>';
 let session=null;
 try{session=(await db.auth.getSession()).data?.session||null}
 catch(error){console.warn('L&M: no se pudo restaurar la sesión',error?.name)}
 state.session=session;state.user=session?.user||null;
 if(!state.user&&!window.LM_RECOVERY?.active)render();
 await loadBranches();
 if(window.LM_RECOVERY?.active){window.LM_RECOVERY.checking=false;render()}
 else if(state.user){await loadProfile();if(state.profile)await loadAll();render()}
 // No esperar operaciones de Supabase dentro de su callback de autenticación.
 db.auth.onAuthStateChange((event,s)=>{
   if(event==='PASSWORD_RECOVERY'||window.LM_RECOVERY?.active)return;
   if(event==='INITIAL_SESSION'||event==='TOKEN_REFRESHED')return;
   if((s?.user?.id||null)===(state.user?.id||null)&&event!=='SIGNED_OUT')return;
   setTimeout(async()=>{
     const nextUser=s?.user||null,previous=state.user?.id||null;
     if(previous!==(nextUser?.id||null)||event==='SIGNED_OUT'){
       state.view='Ventas';state.saleCartOpen=false;state.saleProductsUnavailable=false;state.inventoryUnavailable=false;state.profile=null;state.sales=[];state.products=[];state.inventory=[];state.images=[];state.imports=[];state.importItems=[];state.lotRemaining={};state.cart={};state.saleCustomer='';state.salePriceType='retail';state.lastSaleReceipt=null;state.search='';state.branches=[];state.modal='';
       document.getElementById('network-root')?.remove();document.getElementById('lm-network-dashboard-root')?.remove();app.innerHTML='<main class="authWrap"><p class="notice">Comprobando cuenta…</p></main>';
     }
     state.session=s;state.user=nextUser;window.LMAppearance?.setAccount(nextUser?.id||null);
     if(state.user){await loadProfile();if(state.user?.id!==nextUser.id)return;await loadBranches();if(state.profile)await loadAll();}
     if((state.user?.id||null)===(nextUser?.id||null))render();
   },0);
 });
}
async function loadBranches(){
  const owner=state.user?.id||null;
  const {data,error}=await db.from('branches').select('id,name').eq('active',true).order('name').abortSignal(AbortSignal.timeout(4500));
  if((state.user?.id||null)!==owner)return;
  state.branches=data||[];
  for(const id of ['requestCity','lmAccessBranch']){
    const pick=byId(id);if(!pick)continue;
    const previous=pick.value;
    pick.replaceChildren(new Option(error?'No se pudieron cargar las ciudades':'Selecciona una ciudad',''));
    state.branches.forEach(b=>pick.append(new Option(b.name,b.id)));
    if(previous)pick.value=previous;
    if(id==='requestCity'&&byId('lmReloadCities'))byId('lmReloadCities').hidden=state.branches.length>0;
  }
}
async function loadProfile(){const user=state.user?.id;if(!user)return;const {data,error}=await db.from('profiles').select('id,display_name,role,branch_id,must_change_password,branches(name,lm_workspace_label)').eq('id',user).maybeSingle();if(state.user?.id!==user)return;if(error)console.error(error);state.profile=data||null}
async function loadAll(){await Promise.all([loadProducts(),loadInventory(),loadImages(),loadSales(),loadImports()])}
async function loadProducts(){const owner=state.user?.id;const {data,error}=await db.from('products').select('*').eq('active',true).order('created_at',{ascending:false});if(state.user?.id!==owner)return;if(error)console.error(error);state.saleProductsUnavailable=!!error;if(!error)state.products=data||[]}
async function loadInventory(){const owner=state.user?.id,space=branchId();if(!space)return;const {data,error}=await db.from('inventory').select('*').eq('branch_id',space);if(state.user?.id!==owner||branchId()!==space)return;if(error)console.error(error);state.inventoryUnavailable=!!error;if(!error)state.inventory=data||[]}
function lmImageObjectPath(url){
 try{const actual=new URL(url),base=new URL(CFG.SUPABASE_URL);if(actual.origin!==base.origin)return null;const prefix='/storage/v1/object/public/product-images/';if(!actual.pathname.startsWith(prefix))return null;return decodeURIComponent(actual.pathname.slice(prefix.length));}catch{return null;}
}
async function loadImages(){
 const owner=state.user?.id,space=branchId();
 const {data,error}=await db.from('product_images').select('*').order('sort_order');
 if(state.user?.id!==owner||branchId()!==space)return;if(error){console.error(error);return;}
 const items=data||[],paths=[...new Set(items.map(x=>lmImageObjectPath(x.image_url)).filter(Boolean))];
 let urls={};if(paths.length){const signed=await db.storage.from('product-images').createSignedUrls(paths,3600);urls=Object.fromEntries((signed.data||[]).filter(x=>x.path&&x.signedUrl).map(x=>[x.path,x.signedUrl]));}
 if(state.user?.id!==owner||branchId()!==space)return;
 state.images=items.map(x=>({...x,image_url:urls[lmImageObjectPath(x.image_url)]||''}));
}
async function loadSales(){const owner=state.user?.id,space=branchId();if(!space)return;const {data,error}=await db.from('sales').select('*').eq('branch_id',space).order('created_at',{ascending:false}).limit(100);if(state.user?.id!==owner||branchId()!==space)return;if(error)console.error(error);state.sales=data||[]}
async function loadImports(){
  const owner=state.user?.id,space=branchId();if(!space)return;
  const {data,error}=await db.from('import_batches').select('*').eq('branch_id',branchId()).order('created_at',{ascending:false});
  if(state.user?.id!==owner||branchId()!==space)return;
  if(error){state.imports=[];state.importItems=[];state.lotRemaining={};return}
  state.imports=data||[];
  if(!state.imports.length){state.importItems=[];state.lotRemaining={};return}
  const [items,states]=await Promise.all([db.from('import_batch_items').select('*').in('batch_id',state.imports.map(x=>x.id)),db.rpc('lm_purchase_states')]);
  if(state.user?.id!==owner||branchId()!==space)return;
  state.importItems=items.data||[];
  state.lotRemaining=Object.fromEntries((states.data||[]).map(x=>[x.batch_id,Number(x.remaining)]));
}

const LM_SIGNUP_KEY='lm.signup.pending.v1';
function lmReadPendingSignup(){try{const p=JSON.parse(sessionStorage.getItem(LM_SIGNUP_KEY)||'null');return p&&typeof p.email==='string'&&p.email.length<=254&&Date.now()-p.time<86400000?p:null}catch{return null}}
function lmClearPendingSignup(){try{sessionStorage.removeItem(LM_SIGNUP_KEY)}catch{}}
function lmAuthSteps(active){return '<div class="lm-auth-steps" aria-label="Paso '+active+' de 3">'+['Cuenta','Verificar','Negocio'].map((v,i)=>'<span class="'+(i+1===active?'current':i+1<active?'done':'')+'" '+(i+1===active?'aria-current="step"':'')+'><b>'+(i+1<active?'✓':i+1)+'</b>'+v+'</span>').join('')+'</div>'}
function lmPasswordField(id,autocomplete,required=false){
 return '<div class="lm-password-wrap"><input id="'+id+'" name="'+id+'" type="password" autocomplete="'+autocomplete+'" '+(required?'minlength="8" required':'')+'><button class="lm-password-eye" type="button" aria-label="Mostrar contraseña" aria-pressed="false" onclick="lmTogglePassword(this,\''+id+'\')" title="Mostrar u ocultar contraseña">'+lmEye(false)+'</button></div>';
}
function lmEye(visible){return '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'+(visible?'<path d="m3 3 18 18"/>':'')+'</svg>'}
function lmTogglePassword(button,id){const input=byId(id);if(!input)return;const visible=input.type==='password';input.type=visible?'text':'password';button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',visible?'Ocultar contraseña':'Mostrar contraseña');button.innerHTML=lmEye(visible);}
function lmShowEmailVerification(email,initial=''){
 if(state.user)return;try{sessionStorage.setItem(LM_SIGNUP_KEY,JSON.stringify({email,time:Date.now()}))}catch{}
 app.innerHTML=`<main class="authWrap lm-verify-screen"><section class="setupCard lm-verify-card">${lmAuthSteps(2)}<div class="lm-verify-icon" aria-hidden="true">✉</div><h1>Verifica tu correo</h1><p>Tu usuario es:</p><p class="lm-verify-email">${esc(email)}</p><p>Si es tu primer registro, busca el mensaje de Importadora L&M en <b>Recibidos</b> y <b>Spam o correo no deseado</b>. Abre el enlace para confirmar tu correo o escribe el código completo si aparece en el mensaje.</p><form id="lmSignupOtpForm"><div class="field"><label for="lmSignupOtp">Código de verificación (si lo recibiste)</label><input id="lmSignupOtp" inputmode="numeric" autocomplete="one-time-code" maxlength="8" pattern="[0-9]{6}|[0-9]{8}" placeholder="Código del correo" required></div><p id="lmVerifyFeedback" role="status" aria-live="polite">${esc(initial)}</p><button type="submit" class="btn primary block" id="lmVerifySignup">Confirmar correo</button></form><button type="button" id="lmResendSignup" class="btn secondary block">Reenviar correo</button><button type="button" id="lmVerifiedLogin" class="btn secondary block">Ya confirmé / Ingresar</button><button type="button" id="lmVerifyChange" class="btn secondary block">Cambiar correo</button><p class="muted">Si ya tienes una cuenta, no necesitas crear otra.</p><button type="button" id="lmVerifyRecover" class="btn secondary block">Recuperar contraseña</button></section></main>`;
 const form=byId('lmSignupOtpForm'),input=byId('lmSignupOtp'),note=byId('lmVerifyFeedback'),resend=byId('lmResendSignup'),verify=byId('lmVerifySignup');let busy=false;
 const message=(msg,error=false)=>{note.textContent=msg;note.setAttribute('role',error?'alert':'status');};
 byId('lmVerifiedLogin').onclick=()=>{if(busy)return;showLogin();byId('email').value=email;byId('password').focus();};
 byId('lmVerifyChange').onclick=()=>{if(!busy){showSignup();byId('email').focus();}};
 byId('lmVerifyRecover').onclick=()=>{if(!busy){showLogin();window.lmOpenRecovery?.(email);}};
 form.onsubmit=async e=>{e.preventDefault();const token=input.value.trim();if(busy||!/^(?:[0-9]{6}|[0-9]{8})$/.test(token)){if(!busy)message('Escribe el código completo del correo.',true);return;}busy=true;verify.disabled=true;resend.disabled=true;try{
 const {data,error}=await db.auth.verifyOtp({email,token,type:'signup'});
 if(!form.isConnected)return;
 if(error||!data?.session){message(error?.status===429?'Demasiados intentos. Espera antes de volver a probar.':'Código incorrecto o vencido. Usa el correo más reciente.',true);return;}
 lmClearPendingSignup();message('Correo confirmado. Abriendo tu espacio…');
 }catch{if(form.isConnected)message('No se pudo verificar el código. Comprueba tu conexión.',true)}finally{busy=false;verify.disabled=false;resend.disabled=false;}};
 resend.onclick=async()=>{if(busy)return;busy=true;resend.disabled=true;verify.disabled=true;try{
 const {error}=await db.auth.resend({type:'signup',email,options:{emailRedirectTo:'https://naturavidabo.github.io/IMPORTADORA-L-M/'}});
 if(!form.isConnected)return;
 if(error){message(error.status===429||error.code==='over_email_send_rate_limit'?'Límite de envíos alcanzado. Espera antes de volver a intentar.':'El servicio de correo rechazó la solicitud. Intenta más tarde.',true);return;}
 message('Solicitud de reenvío aceptada. Revisa Recibidos y Spam; el servidor no garantiza la entrega.');
 }catch{if(form.isConnected)message('No se pudo solicitar otro correo. Revisa tu conexión.',true)}finally{busy=false;verify.disabled=false;setTimeout(()=>{if(resend.isConnected)resend.disabled=false},60000);}};
 input.focus();
}

function authScreen(forceLogin=false){const pending=lmReadPendingSignup();if(!forceLogin&&pending&&!window.LM_RECOVERY?.active)return lmShowEmailVerification(pending.email);app.innerHTML=`<main class="authWrap lm-access-page"><div class="authCard"><section class="authBrand lm-login-brand"><img class="lm-login-logo" src="icons/icon-lm.svg" width="160" height="160" alt="L&amp;M Importadora"></section><section class="authForm"><div class="authTabs"><button type="button" class="active" id="loginTab" onclick="showLogin()">Ingresar</button><button type="button" id="signupTab" onclick="showSignup()">Crear cuenta</button></div><div id="authBody">${loginForm()}</div></section></div></main>`}
function loginForm(){return `<h2>Bienvenido</h2><p class="muted">Ingresa con tu correo y contraseña.</p><div class="field"><label>Correo</label><input id="email" type="email" placeholder="correo@gmail.com"></div><div class="field"><label>Contraseña</label>${lmPasswordField("password","current-password")}</div><div id="lmLoginFeedback" role="status" aria-live="polite"></div><button id="lmLoginSubmit" type="button" class="btn primary block" onclick="signIn()">Ingresar</button><button class="btn secondary block" type="button" onclick="lmOpenRecovery()">Olvidé mi contraseña</button>`}
function signupForm(){return `${lmAuthSteps(1)}<h2>Crea tu propio acceso</h2><form id="lmSignupForm" onsubmit="return signUp(event)" novalidate>
<div class="field"><label for="requestName">Tu nombre</label><input id="requestName" name="name" maxlength="120" autocomplete="name" required></div>
<div class="field"><label for="requestWorkspace">Nombre de tu negocio (opcional)</label><input id="requestWorkspace" name="workspace" maxlength="100" autocomplete="organization"><small>Tendrás un espacio de trabajo independiente.</small></div>
<div class="field"><label for="email">Correo</label><input id="email" type="email" name="email" autocomplete="email" required></div>
<div class="field"><label for="password">Contraseña (mínimo 8 caracteres)</label>${lmPasswordField("password","new-password",true)}</div>
<div class="field"><label for="password2">Repite tu contraseña</label>${lmPasswordField("password2","new-password",true)}</div>
<div id="lmSignupFeedback" role="status" aria-live="polite" tabindex="-1"></div><button id="lmSignupSubmit" type="submit" class="btn primary block">Crear mi cuenta</button></form>`}
function showLogin(){lmClearPendingSignup();if(!byId('authBody'))authScreen(true);byId('authBody').innerHTML=loginForm();byId('loginTab').classList.add('active');byId('signupTab').classList.remove('active')}
function showSignup(){lmClearPendingSignup();if(!byId('authBody'))authScreen(true);byId('authBody').innerHTML=signupForm();byId('signupTab').classList.add('active');byId('loginTab').classList.remove('active')}
async function signIn(){
 const button=byId('lmLoginSubmit'),note=byId('lmLoginFeedback');
 if(!button||button.disabled)return;
 const email=byId('email').value.trim(),password=byId('password').value;
 if(!email||!password){note.textContent='Completa correo y contraseña.';return}
 button.disabled=true;button.textContent='Ingresando…';note.textContent='';
 let signedIn=false;
 try{
   const {data,error}=await db.auth.signInWithPassword({email,password});
   if(error?.code==='email_not_confirmed'){lmShowEmailVerification(email);return;}
   if(error||!data?.session){note.textContent=error?.code==='invalid_credentials'?'Revisa tu correo y contraseña.':'No se pudo iniciar sesión. Intenta nuevamente.';return}
   signedIn=true;
   note.textContent='Sesión iniciada. Abriendo tu cuenta…';
   setTimeout(()=>{
     if(!button.isConnected)return;
     note.textContent='La sesión se inició, pero no se pudo abrir el panel. Vuelve a cargar la página.';
     button.disabled=false;button.textContent='Ingresar';
   },10000);
 }catch{note.textContent='No se pudo abrir la sesión. Intenta nuevamente.'}
 finally{if(!signedIn){button.disabled=false;button.textContent='Ingresar'}}
}
function lmSignupNotice(form,message,error=false,field){
 const note=form.querySelector('#lmSignupFeedback');if(!note)return;
 note.textContent=message;
 note.className=error?'notice lm-signup-error':'notice';
 note.setAttribute('role',error?'alert':'status');
 if(field){field.setAttribute('aria-invalid','true');field.focus()}else if(error){note.focus()}
}
async function lmReloadSignupCities(){
 const button=byId('lmReloadCities'),form=byId('lmSignupForm');
 if(!button||!form)return;
 button.disabled=true;lmSignupNotice(form,'Cargando ciudades…');
 try{await loadBranches();lmSignupNotice(form,state.branches.length?'Selecciona tu sucursal.':'No se pudieron cargar las ciudades. Comprueba tu conexión y reintenta.',!state.branches.length)}
 catch{lmSignupNotice(form,'No se pudieron cargar las ciudades. Reintenta.',true)}
 finally{button.disabled=false}
}
function signUp(event){
 event?.preventDefault();
 const form=byId('lmSignupForm');
 if(form)void lmSendSignup(form);
 return false;
}
async function lmSendSignup(form){
 const field=id=>form.querySelector('#'+id),button=field('lmSignupSubmit');
 if(!button||button.disabled)return;
 for(const f of form.querySelectorAll('[aria-invalid]'))f.removeAttribute('aria-invalid');
 const displayName=field('requestName').value.trim(),workspaceName=field('requestWorkspace').value.trim()||displayName;
 const email=field('email').value.trim(),password=field('password').value,p2=field('password2').value;
 if(!displayName)return lmSignupNotice(form,'Escribe tu nombre.',true,field('requestName'));

 if(!email||!field('email').validity.valid)return lmSignupNotice(form,'Escribe un correo válido.',true,field('email'));
 if(password.length<8)return lmSignupNotice(form,'La contraseña debe tener al menos 8 caracteres.',true,field('password'));
 if(password!==p2)return lmSignupNotice(form,'Las dos contraseñas no coinciden.',true,field('password2'));
 button.disabled=true;button.textContent='Creando cuenta…';lmSignupNotice(form,'Enviando solicitud…');
 let timer;
 try{
   const {data,error}=await Promise.race([
     db.auth.signUp({email,password,options:{emailRedirectTo:'https://naturavidabo.github.io/IMPORTADORA-L-M/',data:{lm_display_name:displayName,lm_workspace_name:workspaceName}}}),
     new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('signup_timeout')),15000)})
   ]);
   if(!form.isConnected)return;
   if(error){
     const messages={
       email_address_invalid:'Escribe un correo válido.',
       weak_password:'El servicio rechazó esa contraseña. Prueba una más larga.',
       user_already_exists:'Este correo ya tiene una cuenta. Usa Ingresar.',
       over_email_send_rate_limit:'Se alcanzó el límite de correos. Revisa tu bandeja y vuelve a intentar más tarde.',
       email_address_not_authorized:'El servicio de correo no permite enviar a esta dirección. Contacta al administrador.',
       over_request_rate_limit:'Hubo varios intentos. Espera un momento antes de volver a probar.',
       signup_disabled:'No está habilitado el registro de cuentas.',
       unexpected_failure:'No se pudo completar el registro. Intenta de nuevo más tarde.'
     };
     if(error.code==='over_email_send_rate_limit'){lmShowEmailVerification(email,'Se alcanzó el límite de envíos. Revisa tu correo más reciente y espera antes de solicitar otro.');return;}
     return lmSignupNotice(form,messages[error.code]||'No se pudo crear la cuenta. Revisa el correo y la conexión, o intenta ingresar si ya tienes acceso.',true);
   }
   if(data?.session){lmClearPendingSignup();lmSignupNotice(form,'Cuenta creada. Abriendo tu espacio de trabajo…');return;}
   if(!form.isConnected)return;
   field('password').value='';field('password2').value='';
   lmShowEmailVerification(email);
 }catch{
   if(form.isConnected)lmShowEmailVerification(email,'No pudimos confirmar el resultado de la solicitud. Revisa tu correo o intenta reenviarlo.');
 }finally{clearTimeout(timer);button.disabled=false;button.textContent='Crear mi cuenta'}
}
async function logout(){await db.auth.signOut()}

function profileSetup(){
 const request=state.user?.user_metadata||{};
 app.innerHTML=`<div class="authWrap"><div class="setupCard">${lmAuthSteps(3)}<h1>Tu espacio de trabajo</h1><p>Crea tu inventario independiente. Tus productos y ventas estarán separados de las demás cuentas.</p><div class="field"><label for="lmAccessName">Tu nombre</label><input id="lmAccessName" maxlength="120" value="${esc(request.lm_display_name||'')}"></div><div class="field"><label for="lmWorkspaceName">Nombre de tu negocio</label><input id="lmWorkspaceName" maxlength="100" value="${esc(request.lm_workspace_name||request.lm_display_name||'')}"></div><p id="lmWorkspaceStatus" role="status" aria-live="polite"></p><button type="button" id="lmWorkspaceSubmit" class="btn primary block" onclick="lmCreateWorkspace()">Abrir mi espacio</button><button type="button" class="btn secondary block" onclick="saveProfile()">Ya tengo un espacio · reintentar</button><button type="button" class="btn secondary block" onclick="logout()">Cerrar sesión</button></div></div>`;
}
async function lmCreateWorkspace(){
 const user=state.user?.id,button=byId('lmWorkspaceSubmit'),note=byId('lmWorkspaceStatus'),name=byId('lmAccessName').value.trim(),workspace=byId('lmWorkspaceName').value.trim();
 if(!user||!button||button.disabled)return;
 if(!name||!workspace){note.textContent='Completa tu nombre y el de tu negocio.';return;}
 button.disabled=true;note.textContent='Preparando tu espacio…';
 try{
  const {data,error}=await db.rpc('lm_create_workspace',{p_name:name,p_workspace:workspace});
  if(state.user?.id!==user)return;
  if(error||!data){note.textContent=error?.code==='PGRST202'?'La función de espacios aún no está habilitada.':error?.message||'No se pudo crear el espacio.';return;}
  await loadProfile();if(state.user?.id!==user)return;
  if(!state.profile){note.textContent='No se pudo cargar el espacio. Pulsa reintentar.';return;}
  await loadBranches();await loadAll();if(state.user?.id===user)render();
 }catch{if(state.user?.id===user)note.textContent='No se pudo confirmar la creación. Puedes reintentar sin duplicar el espacio.';}
 finally{if(button.isConnected)button.disabled=false;}
}
async function saveProfile(){const user=state.user?.id;await loadProfile();if(state.user?.id!==user)return;if(!state.profile)return toast('Todavía no tienes un espacio de trabajo','error');await loadAll();if(state.user?.id===user)render()}

const navItems=[['Ventas','Vender','🛒'],['Inventario','Inventario','▣'],['Más','Más','⋯']];
const navGroup=view=>['Inventario','Importaciones','Catálogo'].includes(view)?'Inventario':view==='Ventas'?'Ventas':'Más';
const lmViews=['Ventas','Inventario','Importaciones','Catálogo','Más','Ajustes','Resumen','Historial de ventas','Gastos','Apariencia','Seguridad'];
function shell(){
  window.LMAppearance?.setAccount(state.user?.id);
  const current=navGroup(state.view);
  app.innerHTML=`<header class="topbar"><div class="brand"><div class="logo" aria-hidden="true">L&M</div><div><strong>Importadora</strong><small style="display:block;font-size:10px;opacity:.75">v${LM_RELEASE}</small></div></div><div class="profile"><small>Sucursal</small><b>${esc(branch())}</b></div></header>${window.lmSessionStorageMode?.()==='memory'?'<p class="notice" role="status">Este navegador no permite recordar tu sesión al recargar.</p>':''}<main id="content"></main><nav id="nav" class="lm-main-nav" aria-label="Navegación principal">${navItems.map(([view,label,icon])=>`<button type="button" ${view===current?'class="active" aria-current="page"':''} onclick="go('${view}')"><span class="lmNavIcon" aria-hidden="true">${icon}</span><span>${label}</span></button>`).join('')}</nav><div id="modal"></div>`;renderView();
}
function go(v){
  if(!lmViews.includes(v))return;
  state.view=v;state.search='';state.modal='';state.saleCartOpen=false;
  if(v==='Importaciones')state.lotHistory=false;
  shell();window.scrollTo?.(0,0);
}
function lmBack(view,label){
  return `<button type="button" class="lm-back" onclick="go('${view}')">‹ ${label}</button>`;
}
function lmMenuRow(label,sub,action){
  return `<button type="button" class="lm-menu-row" onclick="${action}"><span><b>${label}</b><small>${sub}</small></span><span aria-hidden="true">›</span></button>`;
}
function searchBox(){return `<div class="toolbar"><div class="search"><input id="lmProductSearch" type="search" aria-label="Buscar productos" placeholder="Buscar nombre, variante o código" value="${esc(state.search)}" oninput="lmUpdateProductSearch(this.value)"></div></div>`}
// Group presentation only: product IDs, SKU, stock and all sale history stay separate.
function lmVariantKey(p){
 const norm=v=>String(v??'').trim().toLocaleLowerCase('es').replace(/\s+/g,' ');
 if(!norm(p.variant))return 'id:'+p.id;
 return JSON.stringify([norm(p.created_by),norm(p.name),norm(p.model),norm(p.category||'General'),norm(p.brand)]);
}
function lmVariantGroups(ps){
 const groups=new Map();
 for(const p of ps){const key=lmVariantKey(p);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
 return [...groups.values()];
}
function lmStockBadge(n,suffix='un.'){
 n=Number(n)||0;
 return n<=0?'<strong style="display:inline-block;border:1px solid #b91c1c;background:#fee2e2;color:#991b1b;border-radius:6px;padding:2px 6px">AGOTADO</strong>':esc(n)+' '+suffix;
}
const LM_COLORS={'Blanco':'#ffffff','Crema':'#fff2d1','Beige':'#d9bf96','Amarillo':'#facc15','Mostaza':'#c99720','Naranja':'#fb923c','Rojo':'#dc2626','Guindo':'#8b1c39','Rosado':'#ec4899','Fucsia':'#db2777','Lila':'#a78bfa','Morado':'#7c3aed','Violeta':'#9333ea','Celeste':'#38bdf8','Azul':'#2563eb','Azul marino':'#172554','Turquesa':'#14b8a6','Verde':'#22c55e','Verde claro':'#a3e635','Verde oliva':'#737d32','Café':'#8b5e3c','Gris':'#94a3b8','Negro':'#171717','Dorado':'#d4af37','Plateado':'#c0c0c0','Transparente':'#f1f5f9','Multicolor':'#d946ef'};
function lmVariantColor(value){
 const name=Object.keys(LM_COLORS).find(k=>k.toLowerCase()===String(value||'').trim().toLowerCase());
 const color=LM_COLORS[name]||'#94a3b8';
 const style=name==='Multicolor'?'background:conic-gradient(#dc2626,#facc15,#22c55e,#2563eb,#dc2626)':'background:'+color;
 return '<span aria-hidden="true" style="display:inline-block;width:17px;height:17px;border:1px solid #776b57;border-radius:50%;'+style+'"></span>';
}
function lmVariantCard(group,mode){
 const p=group[0],photo=group.find(v=>primaryImg(v)),sale=mode==='sale';
 const photoTarget=photo||[...group].sort((a,b)=>num(inv(branch(),b.id).stock)-num(inv(branch(),a.id).stock))[0];
 const quantity=group.reduce((sum,v)=>sum+Math.max(0,num(inv(branch(),v.id).stock)),0);
 const priceOf=v=>sale?lmSalePrice(inv(branch(),v.id)):num(inv(branch(),v.id).price);
 const prices=group.map(priceOf),same=prices.every(value=>value===prices[0]);
 const mayAdd=!sale&&mode==='edit'&&(state.profile?.role==='admin'||p.created_by===state.user?.id);
 const locked=!!(state.saleBusy||lmPendingSale());
 const buttons=group.map(v=>{
  const d=inv(branch(),v.id),color=v.variant||'Sin color',price=priceOf(v),stock=num(d.stock),selected=Number(state.cart[v.id]||0);
  const label=esc(color),id=esc(v.id),badge=lmStockBadge(stock),priceText=!same?' <small>'+(price?money(price):'Sin precio')+'</small>':'';
  const count=group.filter(o=>String(o.variant||'').trim().toLowerCase()===String(v.variant||'').trim().toLowerCase()).length;
  const text=lmVariantColor(color)+' '+label+(count>1?' · '+esc(v.code):'');
  if(!sale)return `<div class="lm-model-variant" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border:1px solid #dfd8c7;border-radius:10px"><span>${text}${priceText}</span><b>${badge}</b></div>`;
  return `<div class="lm-variant-qty" data-selected="${selected>0}" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px;border:1px solid ${selected?'#c9a44f':'#dfd8c7'};border-radius:12px;background:${selected?'#fff4d5':'#fffdf8'}"><div><b>${text}</b><br><small>${badge}${priceText}</small></div><div role="group" aria-label="Cantidad ${label}" style="display:flex;align-items:center;gap:6px"><button type="button" class="btn secondary" aria-label="Quitar ${label}" style="min-width:38px;min-height:38px;padding:0" onclick="changeQty('${id}',-1)" ${locked||selected<=0?'disabled':''}>−</button><strong aria-live="polite" style="min-width:25px;text-align:center">${selected}</strong><button type="button" class="btn primary" aria-label="Agregar ${label}" style="min-width:38px;min-height:38px;padding:0" onclick="addCart('${id}')" ${locked||stock<=selected||price<=0?'disabled':''}>+</button></div></div>`;
 }).join('');
 const img=photo?`<img src="${esc(primaryImg(photo))}" alt="${esc(p.name)}" loading="lazy" decoding="async">`:'<span aria-label="Sin foto" style="font-size:3rem">📦</span>';
 const selectedTotal=group.reduce((sum,v)=>sum+Number(state.cart[v.id]||0),0);
 const photoAction=!sale&&mode==='edit'?`<button type="button" class="btn secondary" onclick="lmOpenModelEditor('${esc(photoTarget.id)}')">Editar ficha</button>`:'';
 return `<article class="lm-model-card card"><button type="button" class="lm-model-photo" aria-label="Ampliar foto de ${esc(p.name)}" onclick="lmOpenPhoto(\'${esc(photoTarget.id)}\')" ${photo?'':'disabled'}>${img}${photo?'<span class="lm-photo-expand">↗</span>':''}</button><div class="lm-model-body"><div class="lm-model-heading"><div><b>${esc(p.name)}</b><br><small>${quantity>0?quantity+' disponibles':lmStockBadge(0)}</small></div><div class="lm-model-price">${same?(prices[0]?money(prices[0]):'Sin precio'):'Por color'}</div></div>${selectedTotal&&sale?`<small style="font-weight:700">${selectedTotal} seleccionada(s)</small>`:''}${quantity>0&&quantity<=2?'<span class="lm-low-stock">Stock bajo</span>':''}${photoAction}<div class="lm-model-controls">${buttons}${mayAdd?`<details class="lm-model-more"><summary>Más opciones</summary><button type="button" class="btn secondary" onclick="lmChooseModelRemoval('${esc(p.id)}')">Retirar del inventario</button></details>`:''}</div></div></article>`;
}
function lmOpenPhoto(id){const p=state.products.find(v=>v.id===id);if(!p||!state.user)return;const photos=[...new Set(lmModelMembers(id).flatMap(v=>imgs(v.id)).filter(Boolean))];if(!photos.length&&primaryImg(p))photos.push(primaryImg(p));if(!photos.length)return;const root=byId('modal');if(!root)return;root.innerHTML=`<div class="modalback lm-photo-back"><section class="modal lm-photo-viewer" role="dialog" aria-modal="true" aria-label="Fotografías del producto"><div class="modalhead"><h3>${esc(p.name)}</h3><button type="button" class="btn secondary" onclick="closeModal()" aria-label="Cerrar fotografía">✕</button></div><div class="lm-photo-gallery">${photos.map(src=>`<img src="${esc(src)}" alt="${esc(p.name)}" loading="lazy">`).join('')}</div></section></div>`;root.querySelector('button')?.focus();}
function lmModelGrid(list){if(list){list.removeAttribute('style');list.classList.add('lm-compact-grid');}}
function lmModelMembers(id){
 const anchor=state.products.find(v=>v.id===id);if(!anchor)return [];
 return state.products.filter(v=>lmVariantKey(v)===lmVariantKey(anchor)&&state.inventory.some(d=>d.product_id===v.id&&!d.lm_archived));
}
function lmOpenNewVariant(id){lmOpenModelEditor(id);const check=byId('lmMultiColor');if(check){check.checked=true;lmToggleColorForm();lmAddColorRow();}}
function lmChooseModelRemoval(id){
 const group=lmModelMembers(id);if(!group.length)return;const n=group.reduce((a,p)=>a+num(inv(branch(),p.id).stock),0);
 byId('modal').innerHTML=`<div class="modalback"><div class="modal" role="dialog" aria-modal="true"><div class="modalhead"><h3>Retirar ficha de Inventario</h3><button class="close" onclick="closeModal()">×</button></div><strong>${esc(group[0].name)}</strong><p>${n} unidades registradas · ${group.length} variante(s)</p><p>Archivar conserva tus datos y permite restaurar la ficha. Eliminar definitivamente borra la ficha, sus cantidades y las referencias de fotos. Si existe historial o la usa otra sucursal, solo se permite archivar.</p><div class="heroActions"><button class="btn primary" onclick="lmArchiveModel('${esc(id)}')">Archivar</button><button class="btn secondary" style="color:#a51f1f!important" onclick="lmDeleteModel('${esc(id)}')">Eliminar definitivamente</button><button class="btn secondary" onclick="closeModal()">Cancelar</button></div></div></div>`;
}
async function lmDeleteModel(id){
 const group=lmModelMembers(id);if(!group.length)return;
 if(group.some(p=>p.created_by!==state.user?.id))return toast('Solo el propietario puede eliminar definitivamente.','error');
 const n=group.reduce((a,p)=>a+num(inv(branch(),p.id).stock),0);
 if(!window.confirm('ELIMINACIÓN DEFINITIVA de '+group[0].name+'. Se borrará la ficha con '+n+' unidades registradas y sus referencias de fotos. No se puede deshacer. ¿Confirmas?'))return;
 const {data,error}=await db.rpc('lm_delete_model_permanently',{p_branch_id:branchId(),p_ids:group.map(p=>p.id)});
 if(error||Number(data)!==group.length)return toast(error?.message||'No se pudo eliminar definitivamente.','error');
 group.forEach(p=>delete state.cart[p.id]);closeModal(true);await Promise.all([loadProducts(),loadInventory(),loadImages()]);renderView();toast('Ficha eliminada definitivamente.');
}
function lmOpenArchived(){
 const archived=state.products.filter(p=>state.inventory.some(d=>d.product_id===p.id&&d.lm_archived&&!d.lm_merged_into)),groups=lmVariantGroups(archived);
 byId('modal').innerHTML=`<div class="modalback"><div class="modal"><div class="modalhead"><h3>Fichas archivadas</h3><button class="close" onclick="closeModal()">×</button></div>${groups.map(g=>`<div class="card"><b>${esc(g[0].name)}</b><p>${g.map(p=>esc(p.variant||'Estándar')+': '+num(inv(branch(),p.id).stock)).join(' · ')}</p><button class="btn secondary" onclick="lmRestoreModel('${esc(g[0].id)}')">Restaurar ficha</button></div>`).join('')||'<p>No hay fichas archivadas.</p>'}</div></div>`;
}
async function lmRestoreModel(id){
 const anchor=state.products.find(p=>p.id===id);if(!anchor)return;
 const ids=state.products.filter(p=>lmVariantKey(p)===lmVariantKey(anchor)&&state.inventory.some(d=>d.product_id===p.id&&d.lm_archived&&!d.lm_merged_into)).map(p=>p.id);
 if(!ids.length||!confirm('¿Restaurar ficha con sus existencias?'))return;
 const {data,error}=await db.from('inventory').update({lm_archived:false,updated_at:new Date().toISOString()}).eq('branch_id',branchId()).in('product_id',ids).eq('lm_archived',true).select('product_id');
 if(error||data?.length!==ids.length)return toast(error?.message||'No se pudo restaurar.','error');
 closeModal(true);await loadInventory();renderView();toast('Ficha restaurada');
}
async function lmArchiveModel(id){
 const group=lmModelMembers(id);if(!group.length)return;
 if(state.profile?.role!=='admin'&&!group.every(p=>p.created_by===state.user?.id))return toast('Sin permiso para retirar esta ficha','error');
 const units=group.reduce((a,p)=>a+num(inv(branch(),p.id).stock),0);
 if(!window.confirm('¿Archivar '+group[0].name+'? Se conservarán '+units+' unidades, las fotos y el historial. No estará disponible para vender hasta restaurarla.'))return;
 const ids=group.map(p=>p.id),{data,error}=await db.rpc('lm_archive_model',{p_branch_id:branchId(),p_ids:ids});
 await loadInventory();renderView();
 if(error||Number(data)!==ids.length)return toast(error?.message||'La ficha cambió, revisa el stock.','error');
 ids.forEach(id=>delete state.cart[id]);closeModal(true);toast('Ficha archivada');
}
function lmOpenModelEditor(id){
 const group=lmModelMembers(id),p=group.find(v=>v.id===id);if(!p)return;
 openProduct(id);
 if(!(state.profile?.role==='admin'||p.created_by===state.user?.id))return;
 const main=byId('lmSaveProduct'),check=byId('lmMultiColor'),d=inv(branch(),id);
 if(!main||!check)return;
 main.dataset.groupId=id;
 const snapshot=group.map(v=>({id:v.id,color:v.variant||'',stock:num(inv(branch(),v.id).stock),updated_at:inv(branch(),v.id).updated_at||null}));
 main.dataset.groupRows=JSON.stringify(snapshot);
 main.dataset.shared=JSON.stringify({name:p.name,category:p.category||'General',brand:p.brand||'',model:p.model||'',cost:Number(lmUnitCostValue(d)),price:num(d.price),wholesale_price:num(d.wholesale_price),contents:d.lm_contents||'',catalog:d.catalog_included!==false});
 check.checked=group.length>1||group.some(v=>!!v.variant);
 lmToggleColorForm(true);byId('lmColorRows').replaceChildren();
 snapshot.forEach(v=>lmAddColorRow(v.color,v.stock,v));
 lmColorTotal();

 byId('pcode').readOnly=true;
 byId('modal').querySelector('.modalhead h3').textContent='Editar modelo';
 const photoIds=new Set([...group.map(v=>v.id),...state.inventory.filter(d=>group.some(v=>v.id===d.lm_merged_into)).map(d=>d.product_id)]);const saved=state.images.filter(x=>photoIds.has(x.product_id)&&(x.product_id!==id||Number(x.sort_order)>3)).map(image=>({image}));
 const gallery=document.createElement('div');gallery.className='field';gallery.innerHTML='<div style="display:grid;gap:8px">'+saved.map(({image},index)=>`<div data-saved-photo="${esc(image.id)}" style="display:flex;gap:8px;align-items:center"><img src="${esc(image.image_url)}" alt="Foto del modelo" style="width:64px;height:64px;object-fit:contain"><span style="flex:1">Foto ${index+1}</span><button type="button" class="btn secondary" onclick="lmRemovePhoto('${esc(image.id)}','${esc(image.product_id)}')">Quitar foto</button></div>`).join('')+'</div>';
 byId('lmPhotoAnchor').after(gallery);
}
function lmPhotoTargetId(fallback){return fallback;}
function lmRemovePhoto(photoId,productId){
 const photo=state.images.find(x=>x.id===photoId&&x.product_id===productId);if(!photo)return;
 if(!window.confirm('¿Quitar esta foto al guardar la ficha?'))return;
 if(!lmRemovedPhotos.some(x=>x.id===photoId))lmRemovedPhotos.push({id:photoId,product_id:productId});
 document.querySelector('[data-saved-photo="'+photoId+'"]')?.remove();
 const main=byId('lmSaveProduct');
 if(lmPhotoTargetId(main?.dataset.groupId)===productId){const preview=document.querySelector('[data-photo-preview="'+photo.sort_order+'"]'),input=byId('photo'+photo.sort_order);if(preview&&!input?.files?.length){preview.innerHTML='<span>📷</span><small>Foto '+photo.sort_order+'</small>';delete preview.dataset.original;}}
}
async function lmSaveGroup(button,status){
 const id=button.dataset.groupId,initial=JSON.parse(button.dataset.shared),old=JSON.parse(button.dataset.groupRows);
 const multi=byId('lmMultiColor').checked,rows=multi?[...document.querySelectorAll('.lm-color-entry')].map(row=>({id:row.dataset.id||null,color:row.querySelector('.lm-color-name').value,stock:row.querySelector('.lm-color-quantity').value})): [{id,color:'',stock:byId('pstock').value}];
 if(rows.length<1)throw Error('Indica el stock.');
 if(multi)lmReadColorEntries(rows.map(r=>({color:r.color,quantity:r.stock})));
 const payload=rows.map(r=>{const prev=old.find(v=>v.id===r.id),q=Number(r.stock);if(!r.stock.trim()||!Number.isInteger(q)||q<0||q>999999)throw Error('Revisa el stock');return {id:r.id,color:r.color.trim(),stock:q,expected_stock:prev?.stock,expected_color:prev?.color,expected_updated_at:prev?.updated_at};});
 const next={name:byId('pname').value.trim(),category:byId('pcategory').value.trim()||'General',brand:byId('pbrand').value.trim(),model:byId('pmodel').value.trim(),cost:Number(byId('plmUnitCost').value),price:Number(byId('pprice').value),wholesale_price:Number(byId('pwholesale').value),contents:byId('plmContents').value.trim(),catalog:byId('pcatalog').checked};
 if(!next.name||!Number.isFinite(next.cost)||next.cost<0||!Number.isFinite(next.price)||next.price<0||!Number.isFinite(next.wholesale_price)||next.wholesale_price<0)throw Error('Revisa nombre, costo y precios.');
 const changes=Object.fromEntries(Object.entries(next).filter(([k,v])=>v!==initial[k]));
 if(!multi&&old.length>1){
  const before=old.reduce((n,r)=>n+r.stock,0),after=Number(byId('pstock').value);
  if(!byId('pstock').value.trim()||!Number.isInteger(after)||after<0||after>999999)throw Error('Ingresa el stock único.');
  if(!confirm('Cambiar a stock único: antes '+before+' unidades por colores; después '+after+' unidades sin color. Se conservarán las fotos y el historial. ¿Confirmas?'))return;
  const {error}=await db.rpc('lm_convert_model_to_single',{p_anchor:id,p_branch_id:branchId(),p_rows:old,p_stock:after,p_changes:changes});if(error)throw error;
  return lmSaveSelectedProductPhotos(id,button,status);
 }
 if(old.length===1&&multi!==!!old[0].color){const before=old[0].stock,after=payload.reduce((sum,r)=>sum+r.stock,0);if(!confirm('Cambiar el modo de stock: antes '+before+' unidades; después '+after+' unidades. ¿Confirmas?'))return;}
 const changed=Object.keys(changes).length||payload.some(r=>!r.id||r.stock!==r.expected_stock||r.color!==r.expected_color);
 if(changed){const {error}=await db.rpc('lm_edit_model_variants',{p_anchor:id,p_branch_id:branchId(),p_rows:payload,p_changes:changes});if(error)throw error;}
 await lmSaveSelectedProductPhotos(lmPhotoTargetId(id),button,status);
}
function lmProductResults(mode,ps=activeProducts()){
  if(ps.length){
    const groups=lmVariantGroups(ps);
    if(mode==='sale')groups.sort((a,b)=>Number(b.some(v=>num(inv(null,v.id).stock)>0))-Number(a.some(v=>num(inv(null,v.id).stock)>0)));
    return groups.map(group=>lmVariantCard(group,mode)).join('');
  }
  if(mode==='sale'&&!state.search.trim()){
    if(state.saleProductsUnavailable)return '<div class="empty lm-sale-empty"><b>No se pudieron cargar los productos.</b><button type="button" class="btn secondary" onclick="lmReloadSaleProducts(this)">Reintentar</button></div>';
    return `<div class="empty lm-sale-empty"><b>Todavía no hay productos para vender.</b><p>Carga los productos de tu lote en Inventario para empezar.</p><button type="button" class="btn primary" onclick="go('Inventario')">Ir a Inventario</button></div>`;
  }
  return `<div class="empty">${state.search.trim()?'No hay productos que coincidan.':'Aún no hay productos.'}</div>`;
}
function lmUpdateProductSearch(value){
  state.search=value;
  const list=byId('lmProductResults');
  if(list){list.innerHTML=lmProductResults(state.view==='Ventas'?'sale':'edit');lmModelGrid(list);}
}
async function lmReloadSaleProducts(button){
 if(button.disabled)return;
 button.disabled=true;button.textContent='Cargando…';
 try{await Promise.all([loadProducts(),loadInventory(),loadImages()])}
 finally{if(state.view==='Ventas')renderView()}
}
function lmJumpToCart(){
 if(window.matchMedia('(max-width:760px)').matches){
   state.saleCartOpen=true;
   renderView();
   window.scrollTo(0,0);
 }
 const cart=byId('lmSaleCart');if(!cart)return;
 cart.focus({preventScroll:true});
 if(!state.saleCartOpen)cart.scrollIntoView({block:'start',behavior:'auto'});
}
function lmBackToSaleProducts(){
 state.saleCartOpen=false;
 renderView();
 window.scrollTo(0,0);
 byId('lmSaleHeading')?.focus({preventScroll:true});
}

function hero(title,sub,actions=''){return `<section class="hero lm-view-head"><div><h1>${title}</h1>${sub?`<p>${sub}</p>`:''}</div>${actions?`<div class="heroActions">${actions}</div>`:''}</section>`}
function thumb(p){const src=primaryImg(p);return `<div class="thumb">${src?`<img src="${esc(src)}" alt="">`:'📦'}</div>`}
function lmSaleCatalogRow(p){
 const d=inv(branch(),p.id), retail=num(d.price), wholesale=num(d.wholesale_price);
 const specs=[d.lm_specs,p.description].find(v=>typeof v==='string'&&v.trim())?.trim();
 return `<article class="product lm-sale-product">${thumb(p)}<div class="info"><b>${esc(p.name)}</b><span>${esc(p.variant||p.category||'General')}</span>${specs?`<small class="lm-sales-specs">${esc(specs)}</small>`:''}</div><div class="lm-sale-prices"><small>Unitario <b>${retail?money(retail):'Sin precio'}</b></small><small>Por mayor <b>${wholesale?money(wholesale):'Sin precio'}</b></small>${lmStockBadge(d.stock,'disponibles')}</div><button type="button" class="miniBtn lm-add-product" aria-label="Agregar ${esc(p.name)}" ${Number(d.stock)<=0||(!retail&&!wholesale)?'disabled':''} onclick="addCart('${p.id}')">Agregar</button></article>`;
}
function lmSetSalePriceType(type){
 if(state.saleBusy||lmPendingSale()||!['retail','wholesale'].includes(type))return;
 state.salePriceType=type;
 renderView();
 byId(type==='retail'?'lmRetailPrice':'lmWholesalePrice')?.focus({preventScroll:true});
}
function productRow(p,mode='normal'){const d=inv(branch(),p.id),sale=mode==='sale',price=sale?lmSalePrice(d):num(d.price);return `<article class="product ${sale?'lm-sale-product':''}">${thumb(p)}<div class="info"><b>${esc(p.name)}</b><span>${esc(p.variant||p.category||'General')}</span><small>${esc(p.code||'')} ${p.brand?'· '+esc(p.brand):''}</small></div><div class="numbers"><b>${price?money(price):'Sin precio'}</b>${lmStockBadge(d.stock)}${mode==='cost'?`<small>Puesto ${money(landed(d))}</small>`:''}</div>${sale?`<button type="button" class="miniBtn lm-add-product" aria-label="Agregar ${esc(p.name)}" ${Number(d.stock)<=0||!price?'disabled':''} onclick="addCart('${p.id}')">Agregar</button>`:''}${mode==='edit'?`<button class="miniBtn" onclick="event.stopPropagation();openProduct('${p.id}')">Ver ficha</button>`:''}</article>`}

function lmInventoryOverview(){
 const available=state.products.filter(p=>state.inventory.some(d=>d.product_id===p.id&&!d.lm_archived)),groups=lmVariantGroups(available),units=available.reduce((a,p)=>a+num(inv(null,p.id).stock),0),low=groups.filter(g=>g.reduce((a,p)=>a+num(inv(null,p.id).stock),0)<=2).length;
 return {models:groups.length,units,low};
}
function lmInventoryGuide(){return '<details class="lm-inventory-guide"><summary>¿Cómo funciona el inventario?</summary><div class="lm-guide-steps"><div><b>1</b><span><strong>Crea tu producto</strong><small>Nombre, fotos y características.</small></span></div><div><b>2</b><span><strong>Registra existencias y precios</strong><small>Stock único o separado por colores, costo y precio de venta.</small></span></div><div><b>3</b><span><strong>Empieza a vender</strong><small>Los productos con stock y precio aparecerán listos en Vender.</small></span></div></div></details>';}
function lmRenderInventory(c){
 const summary=lmInventoryOverview(),failed=state.saleProductsUnavailable||state.inventoryUnavailable;
 c.innerHTML=`<section class="lm-inventory-head"><div><h1>Inventario</h1><p>Organiza tu mercadería y controla tus existencias.</p></div><div class="lm-inventory-symbol" aria-hidden="true">▣</div></section>`;
 if(failed){c.innerHTML+='<section class="card lm-inventory-empty"><h2>No pudimos cargar tu inventario</h2><p>Comprueba tu conexión. Esto no significa que tus productos se hayan eliminado.</p><button type="button" class="btn primary block" onclick="lmRetryInventory(this)">Reintentar</button></section>';return;}
 const metrics=`<div class="lm-inventory-kpis"><div><small>Modelos</small><strong>${summary.models}</strong></div><div><small>Unidades</small><strong>${summary.units}</strong></div><div><small>Stock bajo</small><strong>${summary.low}</strong></div></div>`;
 const tools=`<details class="lm-inventory-tools"><summary>Herramientas de inventario</summary><div class="lm-inventory-tools-list">${lmPremiumMenu('▣','Cargar mercadería','Registrar compras, importaciones y lotes',"go('Importaciones')")}${lmPremiumMenu('▧','Catálogo para clientes','Preparar PDF con tus productos',"go('Catálogo')")}${lmPremiumMenu('↶','Productos archivados','Consultar o recuperar productos',"lmOpenArchived()")}</div></details>`;
 if(!summary.models){
  c.innerHTML+=`<section class="card lm-inventory-empty"><div class="lm-inventory-welcome-icon" aria-hidden="true">＋</div><h2>Empieza con tu primer producto</h2><p>Registra lo que tienes para vender. Puedes incluir fotos, precios y cantidades por color.</p><button type="button" class="btn primary block" onclick="openProduct()">+ Agregar primer producto</button><button type="button" class="btn secondary block" onclick="go(\'Importaciones\')">Cargar una compra o importación</button><button type="button" class="lm-inventory-example-link" onclick="lmInventoryExample()">Ver un ejemplo de producto</button><div class="lm-guide-steps"><div><b>1</b><span><strong>Datos y precio</strong><small>Identifica tu producto y cuánto cuesta.</small></span></div><div><b>2</b><span><strong>Fotos y existencias</strong><small>Indica cuántas unidades tienes.</small></span></div><div><b>3</b><span><strong>Guardar y vender</strong><small>Tu ficha estará disponible en Vender.</small></span></div></div></section>`+metrics+tools;return;
 }
 c.innerHTML+=metrics+'<button type="button" class="btn primary block lm-inventory-add" onclick="openProduct()">+ Agregar producto</button>'+searchBox()+'<div class="lm-inventory-list-label"><b>Mis productos</b><small> Usa Editar ficha para actualizar sus datos.</small></div><div class="products" id="lmProductResults">'+lmProductResults('edit')+'</div>'+tools+lmInventoryGuide();
}
async function lmRetryInventory(button){if(button.disabled)return;const owner=state.user?.id,space=branchId();button.disabled=true;try{await Promise.all([loadProducts(),loadInventory(),loadImages()]);}catch{}finally{if(owner===state.user?.id&&space===branchId()&&state.view==='Inventario')renderView();}}
function lmInventoryExample(){const root=byId('modal');if(!root)return;root.innerHTML='<div class="modalback"><section class="modal lm-example-modal" role="dialog" aria-modal="true" aria-label="Ejemplo de producto"><div class="modalhead"><h3>Ejemplo de ficha</h3><button class="close" onclick="closeModal()" aria-label="Cerrar">×</button></div><p class="muted">Solo es un ejemplo. No se guardará en tu inventario.</p><div class="lm-example-product"><div class="lm-example-photo" aria-hidden="true">▣</div><div><b>Vaso térmico</b><p>Precio de venta: Bs 80</p><p>Costo por unidad: Bs 45</p><p>Celeste: 4 · Rosado: 6</p><strong>10 unidades disponibles</strong></div></div><p>El mismo producto puede tener varios colores sin repetir la ficha. Si no hay variantes, usa stock único.</p><button type="button" class="btn primary block" onclick="closeModal();openProduct()">Crear mi producto</button><button type="button" class="btn secondary block" onclick="closeModal()">Volver</button></section></div>';}

function renderView(){
  const c=byId('content');if(!c)return;
  switch(state.view){
    case 'Ventas': return renderSales(c,activeProducts());
    case 'Inventario': return lmRenderInventory(c);
    case 'Importaciones': return renderImports(c);
    case 'Catálogo': return renderCatalog(c,activeProducts());
    case 'Ajustes': return renderSettings(c);
    case 'Apariencia': return renderAppearance(c);
    case 'Seguridad': return renderSecurity(c);
    case 'Gastos': return renderExpenses(c);
    case 'Resumen': return renderSummary(c);
    case 'Historial de ventas': return lmRenderSalesHistory(c);
    case 'Más': return renderMore(c);
  }
}
function lmPremiumMenu(icon,label,sub,action){return `<button type="button" class="lm-premium-menu" onclick="${action}"><span class="lm-menu-icon" aria-hidden="true">${icon}</span><span><b>${label}</b><small>${sub}</small></span><span class="lm-chevron" aria-hidden="true">›</span></button>`;}
function renderMore(c){
 c.innerHTML=hero('Más','Tu espacio comercial')+`<h2 class="lm-menu-section">MI NEGOCIO</h2><div class="lm-menu-stack lm-premium-menu-list">
 ${lmPremiumMenu('↗','Balance empresarial','Ventas, ganancias y rendimiento',"go('Resumen')")}
 ${lmPremiumMenu('≡','Historial de ventas','Movimientos y recibos',"go('Historial de ventas')")}
 ${lmPremiumMenu('▤','Gastos del negocio','Registra gastos operativos',"go('Gastos')")}
 ${lmPremiumMenu('▣','Compras e importaciones','Lotes y costos',"go('Importaciones')")}
 ${lmPremiumMenu('▧','Catálogo digital','Presentación para clientes',"go('Catálogo')")}
 </div><h2 class="lm-menu-section">PERSONALIZACIÓN Y SEGURIDAD</h2><div class="lm-menu-stack lm-premium-menu-list">
 ${lmPremiumMenu('◎','Mi perfil','Datos comerciales',"go('Ajustes')")}
 ${lmPremiumMenu('◉','Apariencia','Elige tu estilo',"go('Apariencia')")}
 ${lmPremiumMenu('◇','Cuenta y seguridad','Contraseña y sesión',"go('Seguridad')")}
 ${window.LMInstall?.isInstalled()?'':lmPremiumMenu('↓','Instalar aplicación','Acceso directo desde tu pantalla de inicio',"window.LMInstall?.show()")}
 ${lmPremiumMenu('↗','Compartir aplicación','Envía el enlace a otra persona',"window.LMInstall?.share()")}
 </div>`;
}
function renderAppearance(c){c.innerHTML=lmBack('Más','Más')+hero('Apariencia','Elige tu estilo')+'<section class="card"><p class="muted">Preferencia de esta cuenta en este dispositivo.</p><div id="lmAppearanceOptions"></div></section>';window.LMAppearance?.render(byId('lmAppearanceOptions'));}
function renderSecurity(c){c.innerHTML=lmBack('Más','Más')+hero('Cuenta y seguridad','Protege tu acceso')+`<section class="card"><p>${esc(state.user?.email||'')}</p><p class="muted">Tu inventario y ventas pertenecen a tu espacio independiente.</p><button class="btn primary block" onclick="logout()">Cerrar sesión</button><p class="muted">Para recuperar tu contraseña, utiliza «Olvidé mi contraseña» desde la pantalla de ingreso.</p></section>`;}
function renderExpenses(c){
 c.innerHTML=lmBack('Más','Más')+hero('Gastos del negocio','Registra egresos operativos')+`<section class="card"><form id="lmExpenseForm"><div class="field"><label for="lmExpenseDate">Fecha</label><input id="lmExpenseDate" type="date" required value="${lmBalanceDay(new Date())}"></div><div class="field"><label for="lmExpenseLabel">Concepto</label><input id="lmExpenseLabel" maxlength="120" required placeholder="Transporte, publicidad…"></div><div class="field"><label for="lmExpenseAmount">Importe (Bs)</label><input id="lmExpenseAmount" type="number" min="0.01" max="99999999" step=".01" required></div><button class="btn primary block" type="submit">Registrar gasto</button></form></section><section class="card" id="lmExpensesList"><p>Cargando gastos…</p></section>`;
 byId('lmExpenseForm').addEventListener('submit',lmSaveExpense);void lmReadExpenses();
}
async function lmReadExpenses(){
 const root=byId('lmExpensesList'),owner=state.user?.id,space=branchId();if(!root||!space)return;
 try{const {data,error}=await db.from('lm_business_expenses').select('id,expense_date,label,amount').eq('branch_id',space).order('expense_date',{ascending:false}).order('created_at',{ascending:false}).limit(100);if(error)throw error;if(!root.isConnected||owner!==state.user?.id||space!==branchId())return;
 root.innerHTML='<h3>Últimos gastos</h3>'+((data||[]).map(x=>`<div class="lm-balance-product"><div><b>${esc(x.label)}</b><small>${esc(x.expense_date)}</small></div><div><b>${money(x.amount)}</b><button type="button" class="btn secondary" onclick="lmRemoveExpense('${esc(x.id)}')">Eliminar</button></div></div>`).join('')||'<p class="muted">Sin gastos registrados.</p>');}catch{if(root.isConnected)root.textContent='No se pudieron cargar los gastos.';}
}
async function lmSaveExpense(e){
 e.preventDefault();const form=e.currentTarget,owner=state.user?.id,space=branchId(),button=form.querySelector('button'),date=byId('lmExpenseDate').value,label=byId('lmExpenseLabel').value.trim(),amount=Number(byId('lmExpenseAmount').value);
 if(button.disabled||!owner||!space||!label||!date||!Number.isFinite(amount)||amount<=0)return;
 button.disabled=true;try{const signature=JSON.stringify([owner,space,date,label,amount]);if(form.dataset.signature!==signature){form.dataset.signature=signature;form.dataset.request=crypto.randomUUID();}const {error}=await db.from('lm_business_expenses').upsert({id:form.dataset.request,branch_id:space,created_by:owner,expense_date:date,label,amount},{onConflict:'id',ignoreDuplicates:true});if(error)throw error;if(form.isConnected&&owner===state.user?.id){form.reset();delete form.dataset.signature;delete form.dataset.request;byId('lmExpenseDate').value=lmBalanceDay(new Date());toast('Gasto registrado');await lmReadExpenses();}}catch{if(form.isConnected)toast('No se pudo registrar el gasto','error')}finally{button.disabled=false}
}
async function lmRemoveExpense(id){const owner=state.user?.id,space=branchId();if(!owner||!space||!confirm('¿Eliminar este gasto del balance?'))return;const {data,error}=await db.from('lm_business_expenses').delete().eq('id',id).eq('branch_id',space).select('id').maybeSingle();if(owner!==state.user?.id)return;if(error||!data)return toast('No se pudo eliminar','error');await lmReadExpenses();}

let lmBalanceDays=30,lmBalanceCustom=null;
function lmBalanceDay(date){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');}
function lmShiftDay(day,n){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function lmBalanceRange(){const end=lmBalanceCustom?.end||lmBalanceDay(new Date()),start=lmBalanceCustom?.start||lmShiftDay(end,1-lmBalanceDays),days=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;return {start,end,days};}
function renderSummary(c){
 const r=lmBalanceRange();
 c.innerHTML=lmBack('Más','Más')+hero('Balance empresarial',esc(branch()))+`<div class="lm-balance-controls" role="group" aria-label="Periodo">${[7,30,90].map(n=>'<button type="button" class="btn secondary" aria-pressed="'+(!lmBalanceCustom&&n===lmBalanceDays)+'" onclick="lmSetBalanceDays('+n+')">'+n+' días</button>').join('')}</div><details class="lm-ux-details"><summary>Fechas personalizadas</summary><form id="lmBalanceRange"><div class="field"><label>Desde<input name="from" type="date" required value="${r.start}"></label></div><div class="field"><label>Hasta<input name="to" type="date" required value="${r.end}"></label></div><button class="btn secondary" type="submit">Aplicar</button></form></details><div id="lmBalanceData" role="status" aria-live="polite"><p class="notice">Cargando movimientos…</p></div>`;
 byId('lmBalanceRange').addEventListener('submit',e=>{e.preventDefault();const start=e.currentTarget.elements.from.value,end=e.currentTarget.elements.to.value,n=(Date.parse(end)-Date.parse(start))/86400000+1;if(!Number.isFinite(n)||n<1||n>366||end>lmBalanceDay(new Date()))return toast('Elige un periodo válido de hasta 366 días','error');lmBalanceCustom={start,end};renderView();});
 void lmLoadBalance(r);
}
function lmSetBalanceDays(n){if([7,30,90].includes(n)){lmBalanceDays=n;lmBalanceCustom=null;renderView();}}
async function lmBalanceRows(space,start,end){
 const rows=[];for(let offset=0;;offset+=200){const {data,error}=await db.from('sales').select('id,created_at,total,discount,lm_voided_at,sale_items(product_id,quantity,unit_price,unit_cost,lm_product_label)').eq('branch_id',space).gte('created_at',start+'T00:00:00-04:00').lt('created_at',lmShiftDay(end,1)+'T00:00:00-04:00').is('lm_voided_at',null).order('created_at').order('id').range(offset,offset+199);if(error)throw error;rows.push(...(data||[]));if((data||[]).length<200)break;if(offset>=9800)throw Error('Elige menos días');}return rows;
}
async function lmExpenseTotal(space,start,end){let sum=0;for(let offset=0;;offset+=200){const {data,error}=await db.from('lm_business_expenses').select('amount').eq('branch_id',space).gte('expense_date',start).lte('expense_date',end).order('id').range(offset,offset+199);if(error)throw error;for(const row of data||[])sum+=Number(row.amount);if((data||[]).length<200)break;if(offset>=9800)throw Error('Elige menos días');}return sum;}
async function lmLoadBalance(r){
 const root=byId('lmBalanceData'),owner=state.user?.id,space=branchId();if(!root||!owner||!space)return;
 const dates=Array.from({length:r.days},(_,i)=>lmShiftDay(r.start,i)),prevStart=lmShiftDay(r.start,-r.days),prevEnd=lmShiftDay(r.start,-1);
 try{
  const [rows,prevRows,expenses]=await Promise.all([lmBalanceRows(space,r.start,r.end),lmBalanceRows(space,prevStart,prevEnd),lmExpenseTotal(space,r.start,r.end)]);
  if(!root.isConnected||owner!==state.user?.id||space!==branchId())return;
  const balance=lmComputeBalance(rows,dates),prior=lmComputeBalance(prevRows,Array.from({length:r.days},(_,i)=>lmShiftDay(prevStart,i))),stock=state.inventory.filter(d=>!d.lm_archived).reduce((a,d)=>a+num(d.stock),0);
  const byProduct=new Map(balance.products.map(p=>[p.id,p]));for(const d of state.inventory.filter(d=>!d.lm_archived)){const p=state.products.find(x=>x.id===d.product_id);if(!p)continue;const entry=byProduct.get(p.id)||{id:p.id,label:[p.name,p.variant].filter(Boolean).join(' · '),qty:0,revenue:0,cost:0,complete:true};entry.stock=num(d.stock);byProduct.set(p.id,entry);}balance.products=[...byProduct.values()].sort((a,b)=>b.qty-a.qty||b.revenue-a.revenue);
  const delta=prior.revenue>0?((balance.revenue-prior.revenue)/prior.revenue*100).toFixed(1)+'% frente al periodo anterior':prior.revenue===0&&balance.revenue>0?'Periodo anterior sin ventas':'Sin variación';
  const cards=[['Ventas',money(balance.revenue)],['Ganancia bruta',balance.complete?money(balance.gain):'Costo incompleto'],['Gastos operativos',money(expenses)],['Resultado tras gastos registrados',balance.complete?money(balance.gain-expenses):'Costo incompleto'],['Capital en stock',money(stockValue())],['Utilidad potencial',money(potentialProfit())],['Existencias',stock+' un.'],['Sin ventas en el periodo',balance.products.filter(p=>!p.qty&&p.stock>0).length+' productos']];
  root.innerHTML='<section class="card lm-balance-chart"><small>Ventas del periodo</small><h2>'+money(balance.revenue)+'</h2><p class="muted">'+esc(delta)+'</p><div class="lm-balance-controls"><button type="button" class="btn secondary" id="lmGraphSales">Ventas</button><button type="button" class="btn secondary" id="lmGraphGain">Ganancia bruta</button></div><div id="lmBalanceGraphArea">'+lmBalanceGraph(balance.daily,dates)+'</div><small>Importes diarios · Bs · no incluye anulaciones</small></section><div class="lm-balance-kpis">'+cards.map(([k,v])=>'<article class="card"><small>'+k+'</small><strong>'+esc(v)+'</strong></article>').join('')+'</div><section class="card"><h3>Movimiento por producto</h3><div class="field"><label for="lmBalanceProductFilter">Filtrar producto</label><input id="lmBalanceProductFilter" type="search" placeholder="Nombre o color"></div><div id="lmBalanceProductRows"></div><p class="muted">Ganancia bruta = ventas menos costo histórico. El resultado resta únicamente gastos operativos registrados; evita registrar dos veces costos incluidos en los lotes. La utilidad potencial es una estimación del stock actual.</p></section>';
  const graph=byId('lmBalanceGraphArea');byId('lmGraphSales').onclick=()=>{graph.innerHTML=lmBalanceGraph(balance.daily,dates)};byId('lmGraphGain').onclick=()=>{graph.innerHTML=balance.complete?lmBalanceGraph(balance.dailyGain,dates):'<p class="muted">Faltan costos históricos para calcular la ganancia.</p>'};
  const draw=()=>{const q=byId('lmBalanceProductFilter').value.trim().toLowerCase(),list=balance.products.filter(p=>p.label.toLowerCase().includes(q)),max=Math.max(1,...balance.products.map(p=>p.qty));byId('lmBalanceProductRows').innerHTML=list.map(p=>'<div class="lm-balance-product"><div><b>'+esc(p.label)+'</b><small>'+p.qty+' vendidos · '+(p.stock??0)+' en stock</small><div class="lm-product-bar"><span style="width:'+Math.max(0,Math.min(100,p.qty/max*100))+'%"></span></div></div><div><b>'+money(p.revenue)+'</b><small>'+(p.complete?'Margen bruto antes de descuentos: '+money(p.revenue-p.cost):'Costo incompleto')+'</small></div></div>').join('')||'<p class="muted">No hay productos.</p>';};byId('lmBalanceProductFilter').oninput=draw;draw();
 }catch(e){if(root.isConnected&&owner===state.user?.id)root.innerHTML='<p class="notice">No se pudo cargar el balance. <button class="btn secondary" onclick="renderView()">Reintentar</button></p>';}
}
function lmComputeBalance(rows,dates){
 const daily=Object.fromEntries(dates.map(d=>[d,0])),dailyGain={...daily},products=new Map();let revenue=0,cost=0,complete=true;
 for(const sale of rows){if(sale.lm_voided_at)continue;const day=lmBalanceDay(new Date(sale.created_at));if(!(day in daily))continue;const total=Number(sale.total);if(!Number.isFinite(total)){complete=false;continue;}revenue+=total;daily[day]+=total;let saleCost=0;
 const lines=sale.sale_items||[];if(!lines.length)complete=false;
 for(const item of lines){const q=Number(item.quantity),price=Number(item.unit_price),unit=item.unit_cost==null?NaN:Number(item.unit_cost),known=Number.isFinite(unit)&&unit>=0&&Number.isFinite(q)&&q>0&&Number.isFinite(price);if(!known)complete=false;const key=item.product_id,label=item.lm_product_label||'Producto',p=products.get(key)||{id:key,label,qty:0,revenue:0,cost:0,complete:true};p.qty+=q;p.revenue+=q*price;if(known){p.cost+=q*unit;cost+=q*unit;saleCost+=q*unit;}else p.complete=false;products.set(key,p);}
 dailyGain[day]+=total-saleCost;
 }
 return {revenue,cost,gain:revenue-cost,complete,daily,dailyGain,products:[...products.values()]};
}
function lmBalanceGraph(daily,dates){
 const vals=dates.map(d=>Number(daily[d])||0),max=Math.max(0,...vals),min=Math.min(0,...vals),range=max-min||1,y=v=>110-(v-min)/range*90,zero=y(0),points=vals.map((v,i)=>[12+i*296/Math.max(1,vals.length-1),y(v)]);if(points.length===1)points.push([308,points[0][1]]);const line=points.map(p=>p.join(',')).join(' '),area='12,'+zero+' '+line+' 308,'+zero;
 return '<svg role="img" aria-label="Importes entre '+money(min)+' y '+money(max)+'" viewBox="0 0 320 132" width="100%" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="lmGraphFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--lm-accent)" stop-opacity=".28"/><stop offset="100%" stop-color="var(--lm-accent)" stop-opacity=".03"/></linearGradient></defs><path d="M12 20H308 M12 65H308 M12 110H308" stroke="currentColor" opacity=".13"/><path d="M12 '+zero+'H308" stroke="currentColor" opacity=".25"/><polygon points="'+area+'" fill="url(#lmGraphFill)"/><polyline points="'+line+'" fill="none" stroke="var(--lm-accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="'+points.at(-1)[0]+'" cy="'+points.at(-1)[1]+'" r="3" fill="var(--lm-accent)"/></svg><div class="lm-balance-axis"><span>'+dates[0].slice(5)+'</span><span>'+money(min)+' a '+money(max)+'</span><span>'+dates.at(-1).slice(5)+'</span></div>';
}

function lmCartIcon(){return '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h3l3 13h10l3-9H6"/><circle cx="9" cy="21" r="1.4"/><circle cx="18" cy="21" r="1.4"/></svg>'}
function renderSales(c,ps){
 const items=Object.entries(state.cart),pending=lmPendingSale(),units=items.reduce((a,[,q])=>a+q,0);
 const priceType=pending?.p_price_type||state.salePriceType;
 const price=d=>priceType==='wholesale'?num(d.wholesale_price):num(d.price);
 const missing=items.some(([id])=>!price(inv(branch(),id)));
 const total=items.reduce((a,[id,q])=>a+price(inv(branch(),id))*q,0);
 const dockUnits=pending?.p_items?.reduce((a,item)=>a+Number(item.quantity||0),0)||units;
 const pendingTotal=pending?.p_items?.reduce((a,item)=>a+Number(item.expected_price)*Number(item.quantity),0);
 const shownTotal=pending&&Number.isFinite(pendingTotal)?money(pendingTotal):missing?'Falta precio':money(total);
 const lock=pending||state.saleBusy?'disabled':'';
 const cartRows=items.map(([id,q])=>{
   const p=state.products.find(x=>x.id===id),d=inv(branch(),id),line=price(d),label=esc(p?.name||'Producto');
   return `<div class="cartrow"><div class="lm-cart-product">${p&&primaryImg(p)?`<img src="${esc(primaryImg(p))}" alt="" loading="lazy">`:'<span class="lm-cart-placeholder">📦</span>'}<div><b>${label}</b><small>${esc(p?.variant||'')}</small></div></div><div class="qty"><button type="button" aria-label="Quitar una unidad de ${label}" ${lock} onclick="changeQty('${id}',-1)">−</button> ${q} <button type="button" aria-label="Sumar una unidad de ${label}" ${lock} onclick="changeQty('${id}',1)">+</button></div><b>${line?money(line*q):'Sin precio'}</b></div>`;
 }).join('');
 c.innerHTML=`<div class="lm-sell-head"><h1 id="lmSaleHeading" tabindex="-1">Vender</h1>${state.lastSaleReceipt?'<button type="button" class="lm-last-receipt" onclick="openLastReceipt()">Último recibo</button>':''}</div>
 <div class="grid2 sales-layout lm-sales-view ${state.saleCartOpen?'lm-sale-cart-open':''}"><section class="lm-sell-catalog" aria-label="Productos para vender">${searchBox()}<div class="products" id="lmProductResults" >${lmProductResults('sale',ps)}</div></section>
 <aside class="card sticky sale-cart" id="lmSaleCart" tabindex="-1" aria-label="Carrito de venta"><div class="lm-cart-head"><h3>${lmCartIcon()} Carrito</h3><button type="button" class="btn secondary lm-cart-back" onclick="lmBackToSaleProducts()">Ver productos</button></div>${cartRows||'<div class="empty compact">Añade productos para empezar.</div>'}
 ${units||pending?`<div class="lm-sale-price-options" role="group" aria-label="Precio de la venta"><button type="button" id="lmRetailPrice" class="btn" aria-pressed="${priceType==='retail'}" ${lock} onclick="lmSetSalePriceType('retail')">Precio unitario</button><button type="button" id="lmWholesalePrice" class="btn" aria-pressed="${priceType==='wholesale'}" ${lock} onclick="lmSetSalePriceType('wholesale')">Precio por mayor</button></div>
 <div class="costline total" aria-live="polite"><span>Total</span><b>${shownTotal}</b></div>
 ${missing&&!pending?'<p class="notice" role="status">Un producto no tiene ese precio. Cambia la modalidad o quítalo del carrito.</p>':''}
 <div class="field"><label for="customer">Nombre del cliente (opcional)</label><input id="customer" placeholder="Nombre" maxlength="120" value="${esc(pending?.p_customer??state.saleCustomer)}" ${lock} oninput="state.saleCustomer=this.value"></div>

 <button type="button" class="btn primary block" id="lmSaleSubmit" ${state.saleBusy||(!pending&&(!total||missing))?'disabled':''} onclick="completeSale()">${pending?'Recuperar venta pendiente':'Confirmar venta'}</button>`:''}
 </aside></div>
 ${!state.saleCartOpen&&(units||pending)?`<div class="lm-cart-dock" aria-live="polite"><button type="button" class="btn primary" onclick="lmJumpToCart()"><span class="lm-cart-bubble">${lmCartIcon()}<span class="lm-cart-count">${dockUnits}</span></span><span class="lm-cart-label"><b>${pending?'Venta pendiente':'Ver carrito'}</b><small>${dockUnits} ${dockUnits===1?'unidad':'unidades'}</small></span><strong>${shownTotal}</strong><span aria-hidden="true">›</span></button></div>`:''}`;
}

function addCart(id){if(state.saleBusy||lmPendingSale())return toast('Revisa primero la venta pendiente.','error');const d=inv(branch(),id);if(d.stock<1)return toast('Producto sin stock','error');state.cart[id]=Math.min((state.cart[id]||0)+1,d.stock);renderView()}
function changeQty(id,n){if(state.saleBusy||lmPendingSale())return;state.cart[id]=(state.cart[id]||0)+n;if(state.cart[id]<=0)delete state.cart[id];else state.cart[id]=Math.min(state.cart[id],inv(branch(),id).stock);renderView()}
function lmSalePrice(d){return state.salePriceType==='wholesale'?num(d.wholesale_price):num(d.price)}
function lmPendingKey(){return 'lm-pending-sale:'+String(state.user?.id||'')+':'+String(branchId()||'')}
function lmPendingSale(){try{return JSON.parse(sessionStorage.getItem(lmPendingKey())||'null')}catch{return null}}
async function completeSale(){
  if(state.saleBusy||!state.user||!branchId())return;
  const entries=Object.entries(state.cart);
  const existing=lmPendingSale();
  if(!existing&&(!entries.length||entries.some(([id,q])=>q>inv(branch(),id).stock||!lmSalePrice(inv(branch(),id)))))return toast('Revisa stock y precio antes de vender','error');
  let request=existing;
  if(!request){
    request={p_request_id:crypto.randomUUID(),p_items:entries.map(([product_id,quantity])=>({product_id,quantity,expected_price:lmSalePrice(inv(branch(),product_id)).toFixed(2)})),p_customer:state.saleCustomer.trim()||null,p_method:'other',p_price_type:state.salePriceType};
    try{sessionStorage.setItem(lmPendingKey(),JSON.stringify(request))}catch{return toast('No se puede guardar un reintento seguro en este navegador','error')}
  }
  state.saleBusy=true;
  const key=lmPendingKey(),button=byId('lmSaleSubmit');if(button)button.disabled=true;
  try{
    const {data,error}=await db.rpc('lm_record_sale',request);
    if(error){
      // La base rechazó explícitamente estas órdenes; no hay una venta pendiente de recuperar.
      if(error.code==='P0001'||error.code==='PGRST202')sessionStorage.removeItem(key);
      return toast(error.code==='PGRST202'?'La función segura de ventas aún no está instalada. No se guardó la venta.':error.message||'No se pudo confirmar. Reintenta la misma venta.','error');
    }
    if(!data?.id)return toast('Sin confirmación de servidor. Reintenta la misma venta.','error');
    try{sessionStorage.removeItem(key)}catch{/* The same request ID remains safe to retry. */}
    if(key!==lmPendingKey())return;
    state.cart={};state.saleCartOpen=false;state.saleCustomer='';
    state.lastSaleReceipt={...data,branch:branch()};
    if(state.view==='Ventas'){
      renderView();
      try{openSaleReceipt(state.lastSaleReceipt,{confirmed:true})}
      catch{toast('Venta registrada. Abre el recibo desde «Último recibo».')}
    }else{
      toast('Venta registrada. El recibo está en Historial de ventas.');
    }
    await Promise.allSettled([loadInventory(),loadSales(),loadImports()]);
  }catch{return toast('No se pudo confirmar la conexión. Reintenta la misma venta.','error')}
  finally{state.saleBusy=false;renderView()}
}
async function openLastReceipt(){
  const r=state.lastSaleReceipt,own=branchId(),user=state.user?.id;if(!r||!own||!user)return;
  try{
    const {data,error}=await db.from('sales').select('lm_voided_at,lm_void_reason').eq('id',r.id).eq('branch_id',own).maybeSingle();
    if(branchId()!==own||state.user?.id!==user||state.view!=='Ventas')return;
    if(error||!data)return toast('No se pudo verificar el estado del recibo.','error');
    openSaleReceipt({...r,voided_at:data.lm_voided_at,void_reason:data.lm_void_reason});
  }catch{if(branchId()===own&&state.user?.id===user)toast('No se pudo verificar el estado del recibo.','error')}
}
const lmPaymentNames={cash:'Efectivo',qr:'QR',transfer:'Transferencia',other:'Otro'};
function lmSaleDate(value){
  const date=new Date(value);
  return value&&!Number.isNaN(date.getTime())?new Intl.DateTimeFormat('es-BO',{dateStyle:'short',timeStyle:'short',timeZone:'America/La_Paz'}).format(date):'Fecha no disponible';
}
function lmHistoryResults(search){
  const q=search.trim().toLowerCase();
  const sales=state.sales.filter(s=>s.branch_id===branchId()&&(!q||[s.id,s.customer_name,lmSaleDate(s.created_at),lmPaymentNames[s.payment_method]].join(' ').toLowerCase().includes(q)));
  return sales.map(s=>`<button type="button" class="lm-menu-row" onclick="lmOpenHistoricalReceipt('${esc(s.id)}',this)">
    <span><b>${esc(s.customer_name||'Venta sin nombre')}</b><small>${esc(lmSaleDate(s.created_at))} · ${esc(lmPaymentNames[s.payment_method]||'Otro')}</small><small>Ref. ${esc(String(s.id).slice(0,8))}${s.lm_voided_at?' · Anulada':''}</small></span><b>${money(s.total)}</b>
  </button>`).join('')||`<div class="empty">${q?'No hay ventas que coincidan.':'No hay ventas para mostrar.'}</div>`;
}
function lmRenderSalesHistory(c){
  c.innerHTML=lmBack('Más','Más')+hero('Historial de ventas','Últimas 100 ventas de tu sucursal.')+`<div class="toolbar"><div class="search"><input type="search" placeholder="Buscar cliente o referencia" aria-label="Buscar ventas" oninput="lmFilterSalesHistory(this.value)"></div></div><div class="lm-menu-grid lm-menu-stack" id="lmSalesHistory">${lmHistoryResults('')}</div>`;
}
function lmFilterSalesHistory(value){
  const list=byId('lmSalesHistory');if(list)list.innerHTML=lmHistoryResults(value);
}
async function lmOpenHistoricalReceipt(id,button){
  const sale=state.sales.find(s=>s.id===id&&s.branch_id===branchId());
  if(!sale||!state.user)return;
  const user=state.user.id,own=branchId();
  if(button)button.disabled=true;
  try{
    const {data,error}=await db.from('sale_items').select('product_id,quantity,unit_price,lm_product_label').eq('sale_id',id).order('id');
    if(state.user?.id!==user||branchId()!==own||state.view!=='Historial de ventas')return;
    if(error||!data?.length)return toast('No se pudo recuperar el detalle del recibo.','error');
    openSaleReceipt({id,created_at:sale.created_at,branch:branch(),customer:sale.customer_name,
      payment:sale.payment_method,total:sale.total,discount:sale.discount,price_type:sale.lm_order?.type,voided_at:sale.lm_voided_at,void_reason:sale.lm_void_reason,
      items:data.map(i=>({label:i.lm_product_label||state.products.find(p=>p.id===i.product_id)?.name||'Producto',quantity:i.quantity,price:i.unit_price}))});
  }catch{if(state.user?.id===user&&branchId()===own)toast('No se pudo cargar el recibo.','error')}
  finally{if(button)button.disabled=false}
}
function lmReceiptShort(id){return String(id||'').replace(/-/g,'').slice(0,8).toUpperCase()||'S/N'}
function lmReceiptHTML(r){
 const lines=(r.items||[]).map(i=>`<div class="lm-receipt-line"><div><b>${esc(i.label||'Producto')}</b><small>${esc(i.quantity)} × ${money(i.price)}</small></div><strong>${money(Number(i.price)*Number(i.quantity))}</strong></div>`).join('');
 return `<section class="lm-digital-receipt" aria-label="Recibo de venta"><div class="lm-receipt-logo">L&amp;M</div><header><h2>${esc(r.branch||'Importadora L&M')}</h2><small>RECIBO DE VENTA · N.º ${esc(lmReceiptShort(r.id))}</small></header>${r.voided_at?`<p class="notice">VENTA ANULADA · ${esc(r.void_reason||'No vigente')}</p>`:''}<div class="lm-receipt-meta"><span>${esc(lmSaleDate(r.created_at))}</span><span>${esc(r.branch||'')}</span><span>${esc(r.customer||'Cliente no identificado')}</span><span>${r.price_type==='wholesale'?'Por mayor':'Precio unitario'}</span></div><div class="lm-receipt-lines">${lines}</div>${Number(r.discount)>0?`<div class="costline"><span>Descuento</span><b>${money(r.discount)}</b></div>`:''}<div class="lm-receipt-total"><span>TOTAL</span><strong>${money(r.total)}</strong></div><footer>Recibo comercial · No es factura fiscal.</footer></section>`;
}
function lmMakeReceiptPDF(r){
 if(!window.jspdf?.jsPDF){toast('PDF no disponible.','error');return null;}
 const doc=new window.jspdf.jsPDF({unit:'mm',format:'a5'}),w=doc.internal.pageSize.getWidth(),h=doc.internal.pageSize.getHeight(),ref=lmReceiptShort(r.id);
 const left=12,right=w-12,amountX=right-2,unitX=right-34,qtyX=right-65;
 let y=0,row=0;
 function header(){
   doc.setFillColor(52,43,32);doc.rect(0,0,w,28,'F');doc.setTextColor(255,255,255);doc.setFont('helvetica','bold');doc.setFontSize(19);doc.text('L&M',left,12);doc.setFontSize(10);doc.text(String(r.branch||'IMPORTADORA').slice(0,30),left,19);doc.text('RECIBO DE VENTA',right,12,{align:'right'});doc.setFontSize(9);doc.text('N.º '+ref,right,19,{align:'right'});doc.setTextColor(52,43,32);y=35;
   if(r.voided_at){doc.setTextColor(153,27,27);doc.setFont('helvetica','bold');doc.setFontSize(10);doc.text('VENTA ANULADA',left,y);y+=6;doc.setTextColor(52,43,32);}
 }
 function newPage(){doc.addPage();header();}
 function meta(label,value){
   doc.setFont('helvetica','bold');doc.setFontSize(9);doc.text(label,left,y);doc.setFont('helvetica','normal');
   const lines=doc.splitTextToSize(String(value||'No especificado'),right-left-32);
   for(const line of lines){if(y>h-24)newPage();doc.text(line,left+32,y);y+=4.6;}
 }
 function tableHead(){
   doc.setFillColor(239,229,205);doc.roundedRect(left,y,right-left,8,1,1,'F');doc.setFont('helvetica','bold');doc.setFontSize(8);doc.text('PRODUCTO',left+2,y+5);doc.text('CANT.',qtyX,y+5,{align:'right'});doc.text('P. UNIT.',unitX,y+5,{align:'right'});doc.text('IMPORTE',amountX,y+5,{align:'right'});y+=10;
 }
 header();meta('Fecha',lmSaleDate(r.created_at));meta('Sucursal',r.branch);meta('Cliente',r.customer||'No identificado');meta('Tipo de venta',r.price_type==='wholesale'?'Por mayor':'Unitario');
 const payment=r.payment||r.payment_method;if(payment&&payment!=='other')meta('Pago',lmPaymentNames[payment]||payment);
 if(r.voided_at&&r.void_reason)meta('Motivo',r.void_reason);
 y+=3;if(y>h-30)newPage();tableHead();
 for(const item of r.items||[]){
   doc.setFont('helvetica','normal');doc.setFontSize(8);
   const names=doc.splitTextToSize(String(item.label||'Producto'),qtyX-left-10),lineHeight=4.3;
   let offset=0;
   while(offset<names.length){
     if(y+8>h-23){newPage();tableHead();}
     const count=Math.max(1,Math.min(names.length-offset,Math.floor((h-23-y-3)/lineHeight)));
     const height=Math.max(9,count*lineHeight+4);
     if(row%2===0){doc.setFillColor(249,247,241);doc.rect(left,y,right-left,height,'F');}
     doc.setTextColor(52,43,32);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.text(names.slice(offset,offset+count),left+2,y+4);
     if(offset===0){doc.text(String(item.quantity),qtyX,y+4,{align:'right'});doc.text(money(item.price),unitX,y+4,{align:'right'});doc.setFont('helvetica','bold');doc.text(money(Number(item.price)*Number(item.quantity)),amountX,y+4,{align:'right'});}
     y+=height;offset+=count;if(offset<names.length){newPage();tableHead();}
   }
   row++;
 }
 if(y+32>h-20)newPage();
 if(Number(r.discount)>0){doc.setFont('helvetica','normal');doc.setFontSize(9);doc.text('Descuento',left,y+6);doc.text(money(r.discount),right,y+6,{align:'right'});y+=9;}
 doc.setFillColor(239,229,205);doc.roundedRect(left,y+3,right-left,15,2,2,'F');doc.setFont('helvetica','bold');doc.setFontSize(13);doc.text('TOTAL',left+4,y+13);doc.text(money(r.total),right-4,y+13,{align:'right'});
 const pages=doc.getNumberOfPages();for(let i=1;i<=pages;i++){doc.setPage(i);doc.setDrawColor(212,194,154);doc.line(left,h-17,right,h-17);doc.setTextColor(95,83,64);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.text('Recibo comercial · No es factura fiscal',left,h-11);doc.text(i+'/'+pages,right,h-11,{align:'right'});}
 return doc;
}
function openSaleReceipt(r,{confirmed=false}={}){
 byId('modal').innerHTML=`<div class="modalback"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="lmReceiptHeading"><div class="modalhead"><h3 id="lmReceiptHeading" tabindex="-1">${confirmed?'Venta registrada':'Recibo de venta'}</h3><button type="button" class="close" aria-label="Cerrar recibo" onclick="closeModal()">×</button></div>${lmReceiptHTML(r)}<button type="button" class="btn primary block" id="lmReceiptPdf">Descargar PDF</button><button class="btn secondary block" type="button" id="lmReceiptShare" hidden>Compartir PDF</button>${confirmed?'<button type="button" class="btn secondary block" onclick="closeModal()">Seguir vendiendo</button>':''}<button class="btn danger block" type="button" id="lmVoidReceipt" hidden>Anular venta</button></div></div>`;
 if(confirmed)byId('lmReceiptHeading').focus({preventScroll:true});
 const vbutton=byId('lmVoidReceipt');if(!r.voided_at&&state.view==='Historial de ventas'&&lmFindVoidableSale(r.id)){vbutton.hidden=false;vbutton.onclick=()=>lmOpenVoidSale(r.id);}
 const filename='Recibo-LM-'+lmReceiptShort(r.id)+'.pdf';byId('lmReceiptPdf').onclick=()=>lmMakeReceiptPDF(r)?.save(filename);
 const share=byId('lmReceiptShare');if(typeof File==='function'&&navigator.share&&navigator.canShare){try{share.hidden=!navigator.canShare({files:[new File([],filename,{type:'application/pdf'})]});}catch{}share.onclick=async()=>{const pdf=lmMakeReceiptPDF(r);if(!pdf)return;try{await navigator.share({files:[new File([pdf.output('blob')],filename,{type:'application/pdf'})]});}catch(e){if(e.name!=='AbortError')toast('No se pudo compartir. Puedes descargar el PDF.','error');}};}
}

function lmFindVoidableSale(id){
  if(!['admin','manager'].includes(state.profile?.role)||!state.user||!branchId())return null;
  return state.sales.find(s=>s.id===id&&s.branch_id===branchId()&&s.lm_order&&!s.lm_voided_at);
}
function lmOpenVoidSale(id){
  const sale=lmFindVoidableSale(id);if(!sale)return;
  byId('modal').innerHTML=`<div class="modalback"><div class="modal" role="dialog" aria-label="Anular venta">
    <div class="modalhead"><h3>Anular venta</h3><button class="close" type="button" onclick="closeModal()">×</button></div>
    <p><b>${money(sale.total)}</b> · Ref. ${esc(String(sale.id).slice(0,8))}</p>
    <p>Las unidades volverán al stock y el recibo quedará marcado como anulado. Esto no devuelve dinero al cliente.</p>
    <form onsubmit="event.preventDefault();lmConfirmVoidSale('${esc(sale.id)}')">
      <div class="field"><label for="lmVoidReason">Motivo de la anulación</label><textarea id="lmVoidReason" required minlength="4" maxlength="240" rows="2" placeholder="El cliente cambió de modelo"></textarea></div>
      <div class="heroActions"><button class="btn secondary" type="button" onclick="closeModal()">Volver</button><button id="lmVoidSubmit" class="btn danger" type="submit">Anular y devolver al stock</button></div>
    </form></div></div>`;
  byId('lmVoidReason')?.focus();
}
async function lmConfirmVoidSale(id){
  const sale=lmFindVoidableSale(id),button=byId('lmVoidSubmit'),user=state.user?.id,own=branchId();
  if(!sale||!button||button.disabled)return;
  const reason=byId('lmVoidReason')?.value.trim()||'';
  if(reason.length<4||reason.length>240)return toast('Escribe el motivo de la anulación.','error');
  button.disabled=true;
  try{
    const {data,error}=await db.rpc('lm_void_sale',{p_sale:id,p_reason:reason});
    if(branchId()!==own||state.user?.id!==user)return;
    if(error||data?.id!==id||!data?.voided_at)return toast(error?.message||'No se confirmó la anulación. Puedes reintentar la misma venta.','error');
    if(state.lastSaleReceipt?.id===id)state.lastSaleReceipt=null;
    if(byId('lmVoidSubmit')===button)closeModal();
    await Promise.all([loadInventory(),loadSales(),loadImports()]);
    if(branchId()!==own||state.user?.id!==user)return;
    renderView();toast(data.already_voided?'La venta ya estaba anulada. El stock no se duplicó.':'Venta anulada. Las unidades volvieron al stock.');
  }catch{if(branchId()===own&&state.user?.id===user)toast('No se confirmó la conexión. Verifica en el historial o reintenta.','error')}
  finally{button.disabled=false}
}

function renderImports(c){
  const cards=state.imports.filter(b=>Boolean(b.lm_archived_at)===state.lotHistory).map(b=>{
    const items=state.importItems.filter(i=>i.batch_id===b.id),units=items.reduce((a,i)=>a+Number(i.quantity),0);
    const rem=state.lotRemaining[b.id];
    const label=b.lm_archived_at?'Archivado':rem===0?'Finalizado':b.status==='received'?'Recibido':b.status==='draft'?'Borrador':'En tránsito';
    const heading=b.lm_source==='local'?'Compra local':'Importación';
    return `<article class="importCard"><div class="importTop"><div><span class="pill">${heading} · ${label}</span><h3>${esc(b.reference)}</h3><small>${esc(b.supplier||'Sin proveedor')}</small></div><div class="numbers"><b>${units} u.</b><small>${rem===undefined?'':rem+' restantes'}</small></div></div><div class="heroActions">${b.status==='received'?`<button class="btn secondary" onclick="openPurchaseReport('${b.id}')">Ver ficha del lote</button>`:`<button class="btn secondary" onclick="openImportItem('${b.id}')">Agregar producto</button><button class="btn primary" onclick="lmReviewImport('${b.id}')" ${!items.length||state.lotBusy?'disabled':''}>Revisar costos</button>`}</div></article>`;
  }).join('');
  c.innerHTML=lmBack('Inventario','Inventario')+hero('Compras e importaciones','Registra una compra, añade sus productos y confirma la recepción cuando llegue la mercadería.',`<button class="btn primary" onclick="openImport()">Nuevo lote</button><button class="btn secondary" aria-pressed="${state.lotHistory}" onclick="state.lotHistory=!state.lotHistory;renderView()">${state.lotHistory?'Volver a compras':'Historial'}</button>`)+`<div class="importList">${cards||(state.lotHistory?'<div class="empty">Todavía no hay lotes archivados.</div>':'<section class="card lm-inventory-empty"><h2>Carga tu primera compra</h2><p>Si ya tienes el costo final y las unidades en mano, agrega un producto desde Inventario. Si necesitas calcular flete, impuestos y otros gastos, crea un lote aquí.</p><div class="lm-guide-steps"><div><b>1</b><span><strong>Crea el lote</strong><small>Proveedor, moneda y gastos.</small></span></div><div><b>2</b><span><strong>Agrega sus productos</strong><small>Selecciona fichas de Inventario y registra cantidades y costos de compra.</small></span></div><div><b>3</b><span><strong>Confirma la recepción</strong><small>Solo entonces se sumará el stock.</small></span></div></div><button type="button" class="btn primary block" onclick="openImport()">Crear mi primer lote</button></section>')}</div>`;
}
function openImport(){state.modal='import';byId('modal').innerHTML=`<div class="modalback"><div class="modal"><div class="modalhead"><h3>Nueva compra o importación</h3><button class="close" onclick="closeModal()">×</button></div><div class="grid2"><div class="field"><label>Referencia</label><input id="iref" placeholder="IMP-2026-001"></div><div class="field"><label for="isource">Tipo de compra</label><select id="isource" onchange="if(this.value==='local'){document.getElementById('icurrency').value='BOB';document.getElementById('iexchange').value='1'}"><option value="import">Importación</option><option value="local">Compra local</option></select></div><div class="field"><label>Proveedor</label><input id="isupplier"></div><div class="field"><label>País de origen</label><input id="icountry" placeholder="China"></div><div class="field"><label>Moneda</label><select id="icurrency"><option>USD</option><option>BOB</option><option>CNY</option><option>EUR</option></select></div><div class="field"><label>Tipo de cambio a Bs</label><input id="iexchange" type="number" min="0.0001" step="0.0001" placeholder="Tipo de cambio real"></div><div class="field"><label>Estado</label><select id="istatus"><option value="draft">Borrador</option><option value="in_transit">En tránsito</option></select></div></div><div class="grid2"><div class="field"><label for="ifreight">Flete total del lote (Bs)</label><input id="ifreight" type="number" step="0.01" value="0"></div><div class="field"><label for="iduty">Aduana e impuestos del lote (Bs)</label><input id="iduty" type="number" step="0.01" value="0"></div><div class="field"><label>Logística interna Bs</label><input id="iinternal" type="number" step="0.01" value="0"></div><div class="field"><label>Otros gastos Bs</label><input id="iother" type="number" step="0.01" value="0"></div></div><div class="field"><label>Notas</label><textarea id="inotes" rows="3"></textarea></div><button class="btn primary block" onclick="saveImport()">Guardar lote</button></div></div>`}
async function saveImport(){const reference=byId('iref').value.trim();if(!reference)return toast('La referencia es obligatoria','error');const currency=byId('icurrency').value,exchange=currency==='BOB'?1:Number(byId('iexchange').value);if(!Number.isFinite(exchange)||exchange<=0)return toast('Ingresa un tipo de cambio válido','error');const payload={branch_id:branchId(),reference,lm_source:byId('isource').value,supplier:byId('isupplier').value.trim()||null,origin_country:byId('icountry').value.trim()||null,currency,exchange_rate:exchange,freight_total_bs:num(byId('ifreight').value),duty_total_bs:num(byId('iduty').value),internal_logistics_bs:num(byId('iinternal').value),other_total_bs:num(byId('iother').value),status:byId('istatus').value,notes:byId('inotes').value.trim()||null,created_by:state.user.id};const {error}=await db.from('import_batches').insert(payload);if(error)return toast(error.message,'error');closeModal();await loadImports();toast('Importación creada');renderView()}
function openImportItem(batchId){const b=state.imports.find(x=>x.id===batchId);if(!b||b.status==='received')return;if(!state.products.length){byId('modal').innerHTML='<div class="modalback"><div class="modal"><div class="modalhead"><h3>Primero crea la ficha</h3><button class="close" onclick="closeModal()">×</button></div><p>Antes de añadir un producto a tu lote, crea su ficha en Inventario. Usa stock 0 si todavía no has recibido la mercadería, para que no se cuente dos veces.</p><button type="button" class="btn primary block" onclick="closeModal();go(\'Inventario\');openProduct()">Crear producto</button><button type="button" class="btn secondary block" onclick="closeModal()">Volver al lote</button></div></div>';return;}byId('modal').innerHTML=`<div class="modalback"><div class="modal"><div class="modalhead"><h3>Agregar producto · ${esc(b.reference)}</h3><button class="close" onclick="closeModal()">×</button></div><div class="field"><label>Producto</label><select id="iiProduct"><option value="">Seleccionar...</option>${state.products.map(p=>`<option value="${p.id}">${esc(p.name)} · ${esc(p.variant||p.code||'')}</option>`).join('')}</select></div><div class="grid2"><div class="field"><label>Cantidad</label><input id="iiQty" type="number" min="1" value="1"></div><div class="field"><label>Costo unitario (${esc(b.currency)})</label><input id="iiCost" type="number" step="0.0001" value="0"></div></div><button class="btn primary block" onclick="saveImportItem('${batchId}')">Agregar y recalcular</button></div></div>`}
async function saveImportItem(batchId){const b=state.imports.find(x=>x.id===batchId),product_id=byId('iiProduct').value,quantity=Number(byId('iiQty').value),unit_cost_foreign=Number(byId('iiCost').value);if(!b||b.status==='received')return toast('El lote no se puede editar','error');if(!product_id)return toast('Selecciona un producto','error');if(!Number.isSafeInteger(quantity)||quantity<1||!Number.isFinite(unit_cost_foreign)||unit_cost_foreign<=0)return toast('Ingresa unidades enteras y un costo positivo','error');const unit_origin_bs=unit_cost_foreign*num(b.exchange_rate);const {error}=await db.from('import_batch_items').insert({batch_id:batchId,product_id,quantity,unit_cost_foreign,unit_origin_bs,landed_unit_cost_bs:unit_origin_bs});if(error)return toast(error.message,'error');closeModal();try{await recalcImport(batchId);toast('Producto agregado a la importación')}catch(e){toast('El producto se agregó, pero no se recalculó el lote: '+e.message,'error')}await loadImports();renderView()}
function importCostsByUnit(batch,items){
  const units=items.reduce((sum,item)=>sum+Number(item.quantity),0);
  const values=[batch.freight_total_bs,batch.internal_logistics_bs,batch.duty_total_bs,batch.other_total_bs].map(x=>Number(x??0));
  if(!Number.isSafeInteger(units)||units<=0||items.some(x=>!Number.isSafeInteger(Number(x.quantity))||Number(x.quantity)<=0||!Number.isFinite(Number(x.unit_origin_bs))||Number(x.unit_origin_bs)<0)||values.some(x=>!Number.isFinite(x)||x<0))throw new Error('Revisa las cantidades y los gastos del lote.');
  const [freight,internal,duty,other]=values;
  const each={allocated_freight_bs:(freight+internal)/units,allocated_duty_bs:duty/units,allocated_other_bs:other/units};
  return {units,extraUnit:(freight+internal+duty+other)/units,rows:items.map(x=>({...x,...each,landed_unit_cost_bs:Number(x.unit_origin_bs)+each.allocated_freight_bs+each.allocated_duty_bs+each.allocated_other_bs}))};
}
async function recalcImport(batchId){
  const b=state.imports.find(x=>x.id===batchId);
  if(!b||b.status==='received')throw new Error('El lote no se puede recalcular.');
  const {data:items,error}=await db.from('import_batch_items').select('*').eq('batch_id',batchId);
  if(error)throw error;
  if(!items?.length)return;
  for(const i of importCostsByUnit(b,items).rows){
    const {error:saveError}=await db.from('import_batch_items').update({
      allocated_freight_bs:i.allocated_freight_bs,allocated_duty_bs:i.allocated_duty_bs,
      allocated_other_bs:i.allocated_other_bs,landed_unit_cost_bs:i.landed_unit_cost_bs
    }).eq('id',i.id);
    if(saveError)throw saveError;
  }
}
const lmExpenseFields=[
  ['freight_total_bs','Flete hasta Bolivia'],['duty_total_bs','Aduana e impuestos'],
  ['internal_logistics_bs','Logística interna'],['other_total_bs','Otros gastos']
];
function lmEditableLot(batchId){
  if(!['admin','manager'].includes(state.profile?.role)||!branchId())return null;
  return state.imports.find(b=>b.id===batchId&&b.branch_id===branchId()&&b.status!=='received')||null;
}
function lmLotPreview(batch,items){
  if(!Number.isFinite(Number(batch.exchange_rate))||Number(batch.exchange_rate)<=0||
      items.some(row=>!Number.isFinite(Number(row.unit_cost_foreign))||Number(row.unit_cost_foreign)<=0))throw Error('Revisa el tipo de cambio y los costos unitarios del lote.');
  return importCostsByUnit(batch,items.map(i=>({...i,unit_origin_bs:Number(i.unit_cost_foreign)*Number(batch.exchange_rate)})));
}
async function lmReviewImport(batchId){
  const b=lmEditableLot(batchId);if(!b)return toast('No puedes revisar este lote.','error');
  const initial=byId('modal'),user=state.user?.id,own=branchId(),view=state.view;
  initial.innerHTML='<div class="modalback"><div class="modal"><div class="modalhead"><h3>Costos del lote</h3><button class="close" onclick="closeModal()">×</button></div><p role="status">Cargando el lote…</p></div></div>';
  const current=initial.firstElementChild;
  try{
    const [record,lines]=await Promise.all([db.from('import_batches').select('*').eq('id',batchId).eq('branch_id',own).neq('status','received').maybeSingle(),db.from('import_batch_items').select('*').eq('batch_id',batchId)]);
    if(byId('modal')!==initial||initial.firstElementChild!==current||state.user?.id!==user||branchId()!==own||state.view!==view)return;
    if(record.error||lines.error||!record.data)throw Error('No se pudo recargar el lote. Vuelve a abrirlo.');
    const batch=record.data,calc=lmLotPreview(batch,lines.data||[]);
    const expenses=lmExpenseFields.reduce((sum,[key])=>sum+Number(batch[key]??0),0);
    const origin=calc.rows.reduce((sum,row)=>sum+row.unit_origin_bs*Number(row.quantity),0);
    initial.innerHTML=`<div class="modalback"><div class="modal"><div class="modalhead"><h3>Revisar costos del lote</h3><button class="close" onclick="closeModal()">×</button></div>
      <p><b>${esc(batch.reference)}</b> · ${calc.units} unidades</p>
      <div class="card lm-lot-breakdown">${lmExpenseFields.map(([key,label])=>`<div class="costline"><span>${label}</span><b>${money(batch[key])}</b></div>`).join('')}<div class="costline total"><span>Gastos por unidad</span><b>${money(calc.extraUnit)}</b></div></div>
      <div class="lm-lot-lines">${calc.rows.map(row=>{const p=state.products.find(x=>x.id===row.product_id);return `<div class="card"><b>${esc([p?.name||'Producto',p?.variant].filter(Boolean).join(' · '))}</b><small>${Number(row.quantity)} un. · Compra ${money(row.unit_origin_bs)} / u.</small><div class="costline"><span>Costo final por unidad</span><b>${money(row.landed_unit_cost_bs)}</b></div></div>`}).join('')}</div>
      <div class="costline total"><span>Inversión total</span><b>${money(origin+expenses)}</b></div>
      <p class="muted">Los gastos se reparten por igual entre todas las unidades. El stock solo cambia al confirmar la recepción.</p>
      <div class="heroActions"><button class="btn secondary" onclick="lmEditLotExpenses('${esc(batch.id)}')">Editar gastos</button><button class="btn primary" onclick="receiveImport('${esc(batch.id)}')" ${state.lotBusy?'disabled':''}>Confirmar recepción</button></div></div></div>`;
    state.imports=state.imports.map(existing=>existing.id===batch.id?batch:existing);
  }catch(e){if(byId('modal')===initial&&initial.firstElementChild===current){closeModal();toast(e.message||'No se pudieron revisar los costos.','error');}}
}
function lmEditLotExpenses(batchId){
  const b=lmEditableLot(batchId);if(!b)return;
  byId('modal').innerHTML=`<div class="modalback"><div class="modal"><div class="modalhead"><h3>Gastos del lote en Bs</h3><button class="close" onclick="closeModal()">×</button></div>
    ${lmExpenseFields.map(([key,label])=>`<div class="field"><label for="lmExpense-${key}">${label}</label><input id="lmExpense-${key}" type="number" min="0" step="0.01" value="${Number(b[key]??0)}"></div>`).join('')}
    <button type="button" class="btn primary block" id="lmSaveExpenses" onclick="lmSaveLotExpenses('${esc(batchId)}')">Guardar y revisar</button></div></div>`;
}
async function lmSaveLotExpenses(batchId){
  const b=lmEditableLot(batchId),button=byId('lmSaveExpenses');if(!b||!button||button.disabled)return;
  const own=branchId(),user=state.user?.id;
  const values=Object.fromEntries(lmExpenseFields.map(([key])=>[key,Number(byId('lmExpense-'+key)?.value)]));
  if(Object.values(values).some(v=>!Number.isFinite(v)||v<0))return toast('Ingresa gastos válidos en bolivianos.','error');
  button.disabled=true;
  try{
    const {data,error}=await db.from('import_batches').update(values).eq('id',batchId).eq('branch_id',own).neq('status','received').select('id').maybeSingle();
    if(state.user?.id!==user||branchId()!==own||byId('lmSaveExpenses')!==button)return;
    if(error||!data)return toast('No se guardó. El lote pudo haber cambiado de estado.','error');
    toast('Gastos guardados');await lmReviewImport(batchId);
  }catch{if(byId('lmSaveExpenses')===button)toast('No se pudieron guardar los gastos.','error')}
  finally{button.disabled=false}
}
async function receiveImport(batchId){
  if(state.lotBusy||!lmEditableLot(batchId)||!window.confirm('¿Confirmas recibir este lote y sumar sus unidades al inventario?'))return;
  closeModal();state.lotBusy=true;renderView();
  try{
    const {data,error}=await db.rpc('lm_receive_purchase',{p_batch:batchId});
    if(error||!data?.id)return toast(error?.message||'No hay confirmación. Reintenta el mismo lote.','error');
    await Promise.all([loadInventory(),loadImports()]);
    toast(data.already_received?'El lote ya había sido recibido; no se duplicó':'Lote recibido');
  }catch{return toast('Sin conexión. Reintenta el mismo lote.','error')}
  finally{state.lotBusy=false;renderView()}
}
async function openPurchaseReport(batchId){
  const {data,error}=await db.rpc('lm_purchase_report',{p_batch:batchId});
  if(error||!data)return toast(error?.message||'No se pudo abrir la ficha','error');
  const rows=Array.isArray(data.items)?data.items:[];
  const totals=rows.reduce((a,r)=>({received:a.received+Number(r.received),remaining:a.remaining+Number(r.remaining),investment:a.investment+Number(r.unit_cost)*Number(r.received),revenue:a.revenue+Number(r.revenue),soldCost:a.soldCost+Number(r.sold_cost)}),{received:0,remaining:0,investment:0,revenue:0,soldCost:0});
  byId('modal').innerHTML=`<div class="modalback"><div class="modal"><div class="modalhead"><h3>${esc(data.reference)}</h3><button class="close" onclick="closeModal()">×</button></div>${!rows.length?'<p>Este lote anterior no tiene trazabilidad. No se puede calcular su ganancia con precisión.</p>':`<p>${data.archived_at?'Archivado':data.finalized?'Finalizado':'Activo'} · ${esc(data.received_date||'')}</p><p>Recibidas: ${totals.received} · Vendidas: ${totals.received-totals.remaining} · Restantes: ${totals.remaining}</p><p>Inversión al recibir: ${money(totals.investment)}<br>Ventas: ${money(totals.revenue)}<br>Costo de lo vendido: ${money(totals.soldCost)}<br><b>Ganancia bruta: ${money(totals.revenue-totals.soldCost)}</b></p><small>No incluye gastos de venta no registrados.</small><ul>${rows.map(x=>`<li>${esc(x.label)} · ${Number(x.received)-Number(x.remaining)} vendidas de ${Number(x.received)} · costo por unidad: ${money(x.unit_cost)}</li>`).join('')}</ul>${data.finalized&&!data.archived_at?'<button class="btn primary block" id="lmArchiveLot">Archivar en Historial</button>':''}`}</div></div>`;
  const button=byId('lmArchiveLot');
  if(button)button.onclick=async()=>{
    if(!window.confirm('¿Mover el lote al historial sin borrar sus datos?'))return;
    button.disabled=true;
    try{
      const {data:archived,error:archiveError}=await db.rpc('lm_archive_purchase',{p_batch:batchId});
      if(archiveError||archived!==true)return toast(archiveError?.message||'No se confirmó el archivo','error');
      closeModal();await loadImports();state.lotHistory=true;renderView();toast('Lote archivado en Historial');
    }catch{return toast('No se pudo confirmar el archivo','error')}
    finally{button.disabled=false}
  };
}

function renderCatalog(c,ps){const included=ps.filter(p=>inv(branch(),p.id).catalog_included!==false),available=included.filter(p=>inv(branch(),p.id).stock>0);c.innerHTML=lmBack('Inventario','Inventario')+hero('Catálogo PDF','Elige los productos que verá el cliente.',`<button class="btn primary" onclick="generateCatalogPDF()">Generar catálogo PDF</button>`)+`<div class="field"><label for="lmCatalogMode">Precios que verá el cliente</label><select id="lmCatalogMode" onchange="state.catalogPriceMode=this.value"><option value="retail" ${state.catalogPriceMode==='retail'?'selected':''}>Unitario</option><option value="wholesale" ${state.catalogPriceMode==='wholesale'?'selected':''}>Por mayor</option><option value="none" ${state.catalogPriceMode==='none'?'selected':''}>Sin precios</option></select></div><div class="stats"><div class="stat"><span>Incluidos</span><b>${included.length}</b><small>productos</small></div><div class="stat"><span>Disponibles</span><b>${available.length}</b><small>con stock</small></div><div class="stat"><span>Fotos</span><b>${state.images.length}</b><small>almacenadas</small></div><div class="stat"><span>Sucursal</span><b>${esc(branch())}</b><small>catálogo actual</small></div></div><div class="products">${ps.map(p=>{const d=inv(branch(),p.id);return `<article class="catalogRow">${thumb(p)}<div class="info"><b>${esc(p.name)}</b><span>${esc(p.variant||p.category||'General')}</span><small>${imgs(p.id).length}/3 imágenes · ${d.stock} un.</small></div><div class="catalogPrices"><b>${money(d.price)}</b><small>Mayorista ${money(d.wholesale_price)}</small></div><label class="switch"><input type="checkbox" ${d.catalog_included!==false?'checked':''} onchange="toggleCatalog('${p.id}',this.checked)"><span></span></label></article>`}).join('')||'<div class="empty">No hay productos.</div>'}</div>`}
async function toggleCatalog(productId,val){const {data,error}=await db.from('inventory').update({catalog_included:val}).eq('branch_id',branchId()).eq('product_id',productId).select('product_id').maybeSingle();if(error||!data){renderView();return toast(error?.message||'Guarda primero el inventario de esta sucursal','error')}await loadInventory();renderView()}

function renderSettings(c){
  c.innerHTML=lmBack('Más','Más')+hero('Mi perfil',esc(me().display_name))+`<div class="card lm-profile-card">
    <div class="costline"><span>Correo</span><b>${esc(state.user.email||'')}</b></div>
    <div class="costline"><span>Rol</span><b>${esc(me().role)}</b></div>
    <form id="lmBusinessNameForm" class="field"><label for="lmBusinessName">Nombre comercial</label><input id="lmBusinessName" maxlength="100" required value="${esc(branch())}"><button class="btn secondary" type="submit">Guardar nombre</button></form>
    <div class="heroActions"><button class="btn secondary" onclick="logout()">Cerrar sesión</button></div>
  </div>
  <section class="card"><h2>Apariencia</h2><p class="muted">Personaliza tu espacio. El tema se guarda para tu cuenta en este dispositivo.</p><div id="lmAppearanceOptions"></div></section><details class="lm-ux-details"><summary>Información técnica</summary><p>Versión ${LM_RELEASE}</p><button class="btn secondary" onclick="loadAll().then(renderView)">Sincronizar ahora</button></details>`;
  window.LMAppearance?.render(byId("lmAppearanceOptions"));
  byId('lmBusinessNameForm').addEventListener('submit',async e=>{
   e.preventDefault();const owner=state.user?.id,space=branchId(),form=e.currentTarget,button=form.querySelector('button'),name=byId('lmBusinessName').value.trim();
   if(!owner||!space||!name||button.disabled)return;button.disabled=true;
   try{const {error}=await db.rpc('lm_rename_workspace',{p_name:name});if(error)throw error;if(owner!==state.user?.id||space!==branchId())return;await loadProfile();if(owner===state.user?.id&&space===branchId()){toast('Nombre comercial actualizado');shell();}}
   catch{if(form.isConnected)toast('No se pudo guardar el nombre','error')}finally{button.disabled=false}
  });
}

function lmPricingFigure(base,expense,price){
 const n=Number(price);if(!Number.isFinite(n)||n<=0)return null;
 const net=n-base-expense;
 return {net,margin:100*net/n};
}
function lmPreviewPricing(){
 const field=byId('plmUnitCost'),base=Number(field.value),expense=num(field.dataset.saleExpense);
 if(field.value.trim()===''||!Number.isFinite(base)||base<0)return toast('Ingresa un costo unitario válido','error');
 const retail=lmPricingFigure(base,expense,byId('pprice').value),wholesale=lmPricingFigure(base,expense,byId('pwholesale').value);
 const show=(label,r)=>r?label+': '+money(r.net)+' por unidad ('+r.margin.toFixed(1)+' % del precio)'+(r.net<0?' · pérdida':''):label+': sin precio';
 byId('lmPricePreview').textContent=['Costo unitario: '+money(base)+(expense?' · gasto de venta '+money(expense):''),show('Unitario',retail),show('Por mayor',wholesale)].join(' | ');
}

let lmPaletteRow=null;
function lmSetRowColor(row,color){
 row.querySelector('.lm-color-name').value=color;
 row.querySelector('.lm-color-choice').innerHTML=lmVariantColor(color)+' <span>'+esc(color||'Elegir color')+'</span>';
}
function lmAddColorRow(color='',quantity=0,existing=null){
 const target=byId('lmColorRows');if(!target)return;
 const row=document.createElement('div');row.className='lm-color-entry';row.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) 88px 40px;gap:8px;align-items:center';
 row.innerHTML='<input type="hidden" class="lm-color-name"><button type="button" class="btn secondary lm-color-choice" style="display:flex;gap:8px;align-items:center;text-align:left"></button><input aria-label="Cantidad" class="lm-color-quantity" type="number" min="0" max="999999" step="1" inputmode="numeric"><button type="button" class="btn secondary lm-remove-color" aria-label="Quitar color" style="padding:4px">×</button>';
 row.querySelector('.lm-color-quantity').value=quantity;
 row.querySelector('.lm-color-choice').onclick=()=>lmOpenColorPalette(row);
 if(existing){row.dataset.id=existing.id;row.querySelector('.lm-remove-color').remove();}else row.querySelector('.lm-remove-color').onclick=()=>{row.remove();lmColorTotal();};
 row.addEventListener('input',lmColorTotal);target.append(row);lmSetRowColor(row,color);lmColorTotal();
}
function lmOpenColorPalette(row=null){
 const panel=byId('lmColorPalette');if(!panel)return;row=row||[...byId('lmColorRows').querySelectorAll('.lm-color-entry')].find(v=>!v.querySelector('.lm-color-name').value)||null;lmPaletteRow=row;
 const used=[...byId('lmColorRows').querySelectorAll('.lm-color-entry')].filter(v=>v!==row).map(v=>v.querySelector('.lm-color-name').value.trim().toLowerCase());
 panel.hidden=false;panel.innerHTML='<div class="lm-palette"><strong>Elige un color</strong><div class="lm-palette-grid">'+Object.keys(LM_COLORS).map(color=>'<button type="button" class="btn secondary lm-color-option" data-color="'+esc(color)+'" '+(used.includes(color.toLowerCase())?'disabled':'')+'>'+lmVariantColor(color)+'<span>'+esc(color)+'</span></button>').join('')+'<button type="button" class="btn secondary" id="lmOtherColor">Otro color</button><button type="button" class="btn secondary" id="lmCancelColor">Cerrar</button></div></div>';
 panel.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>lmPickColor(b.dataset.color));
 byId('lmOtherColor').onclick=()=>{const name=window.prompt('Nombre del otro color:');if(name?.trim())lmPickColor(name.trim().slice(0,45));};
 byId('lmCancelColor').onclick=()=>{panel.hidden=true;lmPaletteRow=null;};
}
function lmPickColor(color){
 const panel=byId('lmColorPalette'),row=lmPaletteRow;
 if([...byId('lmColorRows').querySelectorAll('.lm-color-entry')].some(v=>v!==row&&v.querySelector('.lm-color-name').value.trim().toLowerCase()===color.toLowerCase()))return toast('Ese color ya está agregado.','error');
 if(row){lmSetRowColor(row,color);row.querySelector('.lm-color-quantity').focus();}else{lmAddColorRow(color,0);byId('lmColorRows').lastElementChild.querySelector('.lm-color-quantity').focus();}
 panel.hidden=true;lmPaletteRow=null;lmColorTotal();
}
function lmColorTotal(){const rows=[...document.querySelectorAll('.lm-color-entry')];byId('lmColorTotal').textContent='Stock total: '+rows.reduce((sum,r)=>sum+Math.max(0,Math.floor(num(r.querySelector('.lm-color-quantity').value))),0)+' unidades';}
function lmToggleColorForm(initial=false){
 const on=byId('lmMultiColor').checked,stock=byId('pstock'),rows=byId('lmColorRows'),panel=byId('lmColorPalette'),container=byId('lmColorPanel'),field=stock.closest('.field');
 container.hidden=!on;container.style.display=on?'':'none';field.hidden=on;field.style.display=on?'none':'';stock.disabled=on;
 if(!initial){
   const entries=[...rows.querySelectorAll('.lm-color-entry')];
   const total=entries.reduce((sum,r)=>sum+Math.max(0,Math.floor(num(r.querySelector('.lm-color-quantity').value))),0);
   if(on){
     const single=Number(stock.value);
     if(!entries.length)lmAddColorRow('',Number.isInteger(single)&&single>=0?single:0);
     else if(entries.length===1&&Number.isInteger(single)&&single>=0&&rows.dataset.lastSingle!==undefined&&single!==Number(rows.dataset.lastSingle))entries[0].querySelector('.lm-color-quantity').value=single;
     else if(entries.length>1&&rows.dataset.lastSingle!==undefined&&Number.isInteger(single)&&single!==Number(rows.dataset.lastSingle))toast('Conservamos las cantidades por color. Distribuye el nuevo stock único entre los colores antes de guardar.');
   }else{
     if(entries.length)stock.value=String(total);
     rows.dataset.lastSingle=stock.value;
   }
 }
 if(panel)panel.hidden=true;lmColorTotal();
}
function lmToggleWholesale(){const on=byId('lmWholesaleEnabled').checked;byId('pwholesale').closest('.field').hidden=!on;if(!on)byId('pwholesale').value='0';}
function lmReadColorEntries(rows){
 const seen=new Set();return rows.map(row=>{
  const color=row.color.trim(),q=Number(row.quantity),key=color.normalize('NFC').toLocaleLowerCase('es');
  if(!color||!row.quantity.trim()||!Number.isInteger(q)||q<0||q>999999)throw Error('Revisa los colores y cantidades.');
  if(seen.has(key))throw Error('El color '+color+' está repetido. Unifica su cantidad.');seen.add(key);return {color,quantity:q};
 });
}
async function lmSaveModelColors(product,cost,button,status){
 const rows=[...document.querySelectorAll('.lm-color-entry')].map(row=>({color:row.querySelector('.lm-color-name').value,quantity:row.querySelector('.lm-color-quantity').value}));
 const colors=lmReadColorEntries(rows);if(!colors.length)throw Error('Agrega al menos un color.');
 const price=Number(byId('pprice').value),wholesale=Number(byId('pwholesale').value);
 if(!Number.isFinite(price)||price<=0||!Number.isFinite(wholesale)||wholesale<0)throw Error('Revisa los precios.');
 const details={cost,price,wholesale_price:wholesale,lm_specs:byId('plmSpecs').value.trim(),lm_contents:byId('plmContents').value.trim(),lm_differences:byId('plmDifferences').value.trim(),catalog_included:byId('pcatalog').checked};
 const {data,error}=await db.rpc('lm_create_model_variants',{p_branch_id:branchId(),p_product:product,p_inventory:details,p_colors:colors});
 if(error)throw error;if(!Array.isArray(data)||data.length!==colors.length)throw Error('No se pudo verificar el guardado. Recarga Inventario antes de reintentar.');
 // One set of photos, stored on the representative variant. The group card reuses it.
 await lmSaveSelectedProductPhotos(data[0].product_id,button,status);
}
function openProduct(id=''){const p=id?state.products.find(x=>x.id===id):null,d=p?inv(branch(),id):inv(branch(),'');const canEditBase=!p||state.profile?.role==='admin'||p.created_by===state.user.id;const im=p?state.images.filter(x=>x.product_id===p.id):[];lmReleasePhotoPreviews();lmRemovedPhotos=[];byId('modal').innerHTML=`<div class="modalback"><div class="modal"><div class="modalhead"><div><h3>${p?'Editar producto':'Nuevo producto'}</h3></div><button class="close" onclick="closeModal()">×</button></div><div id="lmProductWizardSteps"></div><div class="lm-product-wizard"><section data-product-step="1"><h4>Identifica tu producto</h4><p class="muted">Escribe un nombre fácil de reconocer. Los demás detalles son opcionales.</p><div class="field"><label for="pname">Nombre del producto</label><input id="pname" value="${esc(p?.name||'')}" placeholder="Ej.: Vaso térmico" required></div><input type="hidden" id="pvariant" value="${esc(p?.variant||'')}"><details class="lm-ux-details"><summary>Detalles opcionales</summary><div class="field"><label for="pcode">Código / SKU (opcional)</label><input id="pcode" value="${esc(p?.code||'')}"></div><div class="field"><label>Categoría</label><input id="pcategory" value="${esc(p?.category||'')}" placeholder="Ej.: Televisores"></div><div class="field"><label>Marca</label><input id="pbrand" value="${esc(p?.brand||'')}"></div><div class="field"><label>Modelo</label><input id="pmodel" value="${esc(p?.model||'')}"></div></details><input type="hidden" id="pdesc" value="${esc(p?.description||'')}"><input type="hidden" id="plmSpecs" value="${esc(d.lm_specs||'')}"><input type="hidden" id="plmDifferences" value="${esc(d.lm_differences||'')}"><div class="field"><label for="plmContents">Descripción (opcional)</label><textarea id="plmContents" rows="4" placeholder="Características y accesorios.">${esc(d.lm_contents||'')}</textarea></div></section><section data-product-step="2"><h4>Fotos del producto</h4><p class="muted">Agrega hasta tres fotos. Recomendado: vertical 9:16. También puedes hacerlo después.</p><div class="photoGrid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr))">${[0,1,2].map(i=>`<div class="lm-photo-tile"><label class="photoSlot" style="display:block"><div data-photo-preview="${i+1}">${im.some(x=>Number(x.sort_order)===i+1)?`<img src="${esc(im.find(x=>Number(x.sort_order)===i+1).image_url)}" alt="Foto guardada ${i+1}">`:`<span aria-hidden="true">📷</span><small>Foto ${i+1}</small>`}</div><input id="photo${i+1}" type="file" aria-label="Seleccionar foto ${i+1}" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" title="Recomendado: foto vertical 9:16" style="display:block;width:100%;max-width:100%;min-width:0;font-size:12px;padding:6px 0;cursor:pointer"></label>${p&&canEditBase&&im.some(x=>Number(x.sort_order)===i+1)?`<button type="button" class="btn secondary block" data-saved-photo="${esc(im.find(x=>Number(x.sort_order)===i+1).id)}" onclick="lmRemovePhoto('${esc(im.find(x=>Number(x.sort_order)===i+1).id)}','${esc(p.id)}')">Quitar foto</button>`:''}</div>`).join('')}</div><div id="lmPhotoAnchor"></div></section><section data-product-step="3"><h4>¿Cuántas unidades tienes?</h4><p class="muted">Si todos los artículos son iguales, usa stock único. Si varían por color, activa el interruptor.</p><div class="field"><label for="pstock">Stock único (unidades)</label><input id="pstock" type="number" inputmode="numeric" min="0" max="999999" step="1" value="${d.stock||0}"></div>${canEditBase?`<label class="lm-switch-row"><span><b>Stock por colores</b><small>Actívalo solo si hay colores diferentes.</small></span><input type="checkbox" role="switch" id="lmMultiColor" onchange="lmToggleColorForm()"><span class="lm-toggle-track" aria-hidden="true"></span></label><div id="lmColorPanel" hidden><div id="lmColorRows" style="display:grid;gap:8px"></div><button type="button" class="btn secondary" onclick="lmOpenColorPalette()">+ Añadir color</button><div id="lmColorPalette" hidden></div><strong id="lmColorTotal">Stock total: 0 unidades</strong></div>`:''}</section><section data-product-step="4"><h4>Costos y precios</h4><p class="muted">Registra lo que te costó cada unidad, incluyendo los gastos de importación que ya conozcas. Puedes revisar la ganancia antes de guardar.</p><div class="field"><label for="plmUnitCost">Costo unitario final (Bs)</label><input id="plmUnitCost" type="number" min="0" step="0.01" inputmode="decimal" data-sale-expense="${num(d.lm_sell_expense)}" data-original-cost="${p?lmUnitCostValue(d):''}" value="${p?lmUnitCostValue(d):''}" placeholder="0,00" required ${lmHasCostBreakdown(d)?'readonly':''}>${lmHasCostBreakdown(d)?'<small>Este costo incluye gastos ya registrados. El desglose se conserva en Compras e importaciones.</small>':''}</div>
 <label class="lm-switch-row"><span><b>Precio mayorista</b><small>Opcional</small></span><input type="checkbox" role="switch" id="lmWholesaleEnabled" ${num(d.wholesale_price)>0?'checked':''} onchange="lmToggleWholesale()"><span class="lm-toggle-track" aria-hidden="true"></span></label><div class="grid2"><div class="field"><label for="pprice">Precio unitario (Bs)</label><input id="pprice" type="number" min="0" step="0.01" inputmode="decimal" value="${d.price||0}"></div><div class="field"><label for="pwholesale">Precio por mayor (Bs)</label><input id="pwholesale" type="number" min="0" step="0.01" inputmode="decimal" value="${d.wholesale_price||0}"></div></div>
 <button type="button" class="btn secondary" onclick="lmPreviewPricing()">Ver ganancia estimada</button><div id="lmPricePreview" aria-live="polite"></div><label class="check"><input id="pcatalog" type="checkbox" ${d.catalog_included!==false?'checked':''}> Incluir en catálogo PDF</label></section></div><div id="lmWizardReview" hidden></div><p id="lmWizardFeedback" role="alert"></p><p id="lmPhotoStatus" role="status" aria-live="polite"></p><div class="lm-wizard-actions"><button type="button" class="btn secondary" id="lmWizardBack" hidden>Anterior</button><button type="button" class="btn primary" id="lmWizardNext" hidden>Continuar</button><button type="button" class="btn primary block" id="lmSaveProduct" onclick="saveProduct('${id}')">Guardar producto</button></div></div></div>`;
 lmToggleWholesale();
 if(!id)lmInitProductWizard();
 for(let slot=1;slot<=3;slot++){
   const input=byId('photo'+slot);
   input.addEventListener('change',()=>lmPreviewProductPhoto(input,slot));
 }
 if(!canEditBase){
   const root=byId('modal');
   root.querySelectorAll('#pname,#pvariant,#pcategory,#pbrand,#pmodel,#pcode,#pdesc,#photo1,#photo2,#photo3').forEach(input=>input.disabled=true);
   const note=document.createElement('p');note.className='notice';note.textContent='Ficha base compartida. Puedes editar los costos, precios y detalles de tu sucursal.';
   root.querySelector('.modalhead').after(note);
 }
}
function lmInitProductWizard(){
 const modal=byId('modal')?.querySelector('.modal'),next=byId('lmWizardNext'),back=byId('lmWizardBack'),save=byId('lmSaveProduct');if(!modal||!next||!back||!save)return;
 modal.classList.add('lm-guided-product');let step=1;
 const titles=['Datos','Fotos','Stock','Precios','Revisar'];
 const show=()=>{
  modal.querySelectorAll('[data-product-step]').forEach(x=>x.hidden=Number(x.dataset.productStep)!==step);
  byId('lmProductWizardSteps').innerHTML='<div class="lm-wizard-caption">Paso '+step+' de 5 · '+titles[step-1]+'</div><div class="lm-wizard-progress">'+titles.map((t,i)=>'<span class="'+(i<step?'filled':'')+'"></span>').join('')+'</div>';
  back.hidden=step===1;next.hidden=step===5;save.hidden=step!==5;byId('lmWizardFeedback').textContent='';
  const review=byId('lmWizardReview');review.hidden=step!==5;if(step===5){const multi=byId('lmMultiColor')?.checked,stock=multi?Array.from(modal.querySelectorAll('.lm-color-quantity')).reduce((a,x)=>a+Number(x.value),0):Number(byId('pstock').value),cost=Number(byId('plmUnitCost').value),price=Number(byId('pprice').value);review.innerHTML='<h4>Revisa tu ficha</h4><div class="lm-wizard-review-card"><b>'+esc(byId('pname').value.trim())+'</b><div>Existencias: '+stock+' unidades'+(multi?' · por colores':'')+'</div><div>Costo unitario: '+money(cost)+'</div><div>Precio de venta: '+money(price)+'</div><div>Margen bruto por unidad: '+money(price-cost)+'</div><small>'+(stock>0&&price>0?'Listo para vender al guardar.':'Podrás completar el stock o precio más adelante.')+'</small></div>';}
  modal.scrollTop=0;
 };
 const fail=(message,id)=>{byId('lmWizardFeedback').textContent=message;byId(id)?.focus();return false;};
 const valid=()=>{
  if(step===1&&!byId('pname').value.trim())return fail('Escribe el nombre de tu producto.','pname');
  if(step===3){if(byId('lmMultiColor')?.checked){try{const rows=Array.from(modal.querySelectorAll('.lm-color-entry')).map(row=>({color:row.querySelector('.lm-color-name').value,quantity:row.querySelector('.lm-color-quantity').value}));if(!rows.length)throw Error('Agrega al menos un color.');lmReadColorEntries(rows);}catch(e){return fail(e.message||'Revisa los colores y cantidades.');}}else{const input=byId('pstock'),v=Number(input.value);if(!input.value.trim()||!Number.isInteger(v)||v<0||v>999999)return fail('Ingresa una cantidad entera válida.','pstock');}}
  if(step===4){const cost=byId('plmUnitCost'),v=Number(cost.value),price=byId('pprice'),p=Number(price.value),w=byId('pwholesale'),n=Number(w.value);if(!cost.value.trim()||!Number.isFinite(v)||v<0||v>9999999999||Math.abs(v*100-Math.round(v*100))>.0001)return fail('Ingresa el costo final por unidad, con hasta dos decimales.','plmUnitCost');if(!price.value.trim()||!Number.isFinite(p)||p<0||(byId('lmMultiColor')?.checked&&p<=0))return fail('Ingresa un precio de venta válido.','pprice');if(!Number.isFinite(n)||n<0)return fail('Revisa el precio mayorista.','pwholesale');}
  return true;
 };
 next.onclick=()=>{if(valid()){step=Math.min(5,step+1);show();}};back.onclick=()=>{if(save.disabled||save.dataset.savedId)return;step=Math.max(1,step-1);show();};show();
}

const lmProductPhotoUrls=new Map();
let lmRemovedPhotos=[];
function lmReleasePhotoPreviews(){
 for(const url of lmProductPhotoUrls.values())URL.revokeObjectURL(url);
 lmProductPhotoUrls.clear();
}
function lmAllowedProductPhoto(file){
 const type=file.type?.toLowerCase()||'';
 return file.size>0&&file.size<=12*1024*1024&&(['image/jpeg','image/png','image/webp'].includes(type)||(!type&&/\.(jpe?g|png|webp)$/i.test(file.name)));
}
function lmPreviewProductPhoto(input,slot){
 const preview=input.parentElement.querySelector('[data-photo-preview]'),status=byId('lmPhotoStatus'),file=input.files?.[0];
 if(!file||!preview||!status)return;
 if(!preview.dataset.original)preview.dataset.original=preview.innerHTML;
 const previous=lmProductPhotoUrls.get(slot);
 if(previous)URL.revokeObjectURL(previous);
 lmProductPhotoUrls.delete(slot);
 const reject=message=>{preview.innerHTML=preview.dataset.original;input.value='';status.textContent=message};
 if(!lmAllowedProductPhoto(file)){reject('Foto '+slot+': usa JPG, PNG o WebP de hasta 12 MB.');return}
 const url=URL.createObjectURL(file),img=new Image();
 lmProductPhotoUrls.set(slot,url);
 img.alt='Vista previa de la foto '+slot;
 img.onload=()=>{if(input.isConnected&&lmProductPhotoUrls.get(slot)===url)preview.replaceChildren(img)};
 img.onerror=()=>{if(input.isConnected&&lmProductPhotoUrls.get(slot)===url){URL.revokeObjectURL(url);lmProductPhotoUrls.delete(slot);reject('No se pudo abrir la foto '+slot+'. Elige otra imagen.')}};
 img.src=url;
 status.textContent='';
}
async function compressImage(file){return await new Promise((resolve,reject)=>{const img=new Image(),url=URL.createObjectURL(file);img.onload=()=>{const max=1600,scale=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);const x=c.getContext('2d');x.drawImage(img,0,0,c.width,c.height);c.toBlob(b=>{URL.revokeObjectURL(url);b?resolve(b):reject(new Error('No se pudo procesar imagen'))},'image/jpeg',.84)};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('No se pudo abrir esa imagen'))};img.src=url})}
async function uploadProductImage(productId,file,order){
  if(!lmAllowedProductPhoto(file))throw Error('Usa una foto JPG, PNG o WebP de hasta 12 MB.');
  const blob=await compressImage(file),path=`${state.user.id}/${productId}/${crypto.randomUUID()}-${order}.jpg`;
  const bucket=db.storage.from('product-images');
  const {error}=await bucket.upload(path,blob,{contentType:'image/jpeg',upsert:false});if(error)throw error;
  const image_url=bucket.getPublicUrl(path).data.publicUrl;
  const old=state.images.find(x=>x.product_id===productId&&Number(x.sort_order)===order);
  const result=old?await db.from('product_images').update({image_url}).eq('id',old.id).select('id').single():
    await db.from('product_images').insert({product_id:productId,image_url,sort_order:order,created_by:state.user.id}).select('id').single();
  if(result.error){try{await bucket.remove([path])}catch{}throw result.error}
  return image_url;
}
async function saveProduct(id=''){
 const button=byId('lmSaveProduct'),status=byId('lmPhotoStatus');
 if(!button||button.disabled||button.hidden)return;
 button.disabled=true;button.textContent='Guardando…';
 const form=button.closest('.modal');
 const files=[...form.querySelectorAll('.photoGrid input:not(:disabled)')];
 files.forEach(input=>input.disabled=true);
 try{await lmSaveProductForm(id,button,status)}
 catch(error){status.textContent=error?.message||'No se pudo guardar el producto.';toast(status.textContent,'error')}
 finally{if(button.isConnected){files.forEach(input=>input.disabled=false);button.disabled=false;button.textContent=button.dataset.savedId?'Reintentar fotos':'Guardar producto'}}
}
async function lmSaveProductForm(id,button,status){
 if(button.dataset.savedId)return lmSaveSelectedProductPhotos(button.dataset.savedId,button,status);
 if(button.dataset.groupId)return lmSaveGroup(button,status);
 const product={name:byId('pname').value.trim(),variant:byId('pvariant').value.trim()||null,category:byId('pcategory').value.trim()||'General',brand:byId('pbrand').value.trim()||null,model:byId('pmodel').value.trim()||null,code:byId('pcode').value.trim()||(id?state.products.find(x=>x.id===id)?.code||'':'LM-'+crypto.randomUUID().slice(0,16).toUpperCase()),description:byId('pdesc').value.trim()||null,active:true,created_by:id?(state.products.find(x=>x.id===id)?.created_by||state.user.id):state.user.id};if(!product.name||!product.code){status.textContent='Completa el nombre para guardar el producto.';byId(product.name?'pcode':'pname')?.focus();return}const costInput=byId('plmUnitCost'),cost=Number(costInput.value),prior=id?inv(branch(),id):null;
 if(!id&&byId('pvariant').required&&!product.variant){status.textContent='Escribe el nuevo color. Si solo quieres agregar fotos, vuelve a la ficha existente.';byId('pvariant').focus();return;}
 if(costInput.value.trim()===''||!Number.isFinite(cost)||cost<0||cost>9999999999||Math.abs(cost*100-Math.round(cost*100))>0.0001){
   status.textContent='Ingresa el costo unitario puesto aquí, con hasta dos decimales.';
   costInput.focus();return;
 }
 if(!id&&byId('lmMultiColor')?.checked)return lmSaveModelColors(product,cost,button,status);
 const stockInput=byId('pstock'),stockValue=Number(stockInput.value);
 const retailInput=byId('pprice'),retail=Number(retailInput.value),wholesale=Number(byId('pwholesale').value);if(!retailInput.value.trim()||!Number.isFinite(retail)||retail<0||!Number.isFinite(wholesale)||wholesale<0)throw Error('Revisa el precio de venta y el precio mayorista.');
 if(stockInput.value.trim()===''||!Number.isInteger(stockValue)||stockValue<0||stockValue>999999)throw Error('El stock único debe ser un número entero entre 0 y 999999.');
 const costChanged=!id||(!costInput.readOnly&&!lmHasCostBreakdown(prior||{})&&cost!==Number(costInput.dataset.originalCost));
 const costFields=costChanged?{cost,cost_origin:cost,logistics_cost:0,duty_cost:0,other_cost:0}:{};
 let productId=id;if(id){const source=state.products.find(x=>x.id===id);if(state.profile?.role==='admin'||source?.created_by===state.user.id){const {error}=await db.from('products').update(product).eq('id',id).select('id').single();if(error)return toast(error.message,'error')}}else{const {data,error}=await db.from('products').insert(product).select('id').single();if(error)return toast(error.message,'error');productId=data.id}const inventory={branch_id:branchId(),product_id:productId,stock:Math.floor(num(byId('pstock').value)),...costFields,price:num(byId('pprice').value),wholesale_price:num(byId('pwholesale').value),lm_specs:byId('plmSpecs').value.trim(),lm_contents:byId('plmContents').value.trim(),lm_differences:byId('plmDifferences').value.trim(),catalog_included:byId('pcatalog').checked,updated_at:new Date().toISOString()};const {error:ierr}=await db.from('inventory').upsert(inventory,{onConflict:'branch_id,product_id'});if(ierr)return toast(ierr.message,'error');await lmSaveSelectedProductPhotos(productId,button,status)}
async function lmSaveSelectedProductPhotos(productId,button,status){
 const failures=[];
 for(const pending of [...lmRemovedPhotos]){try{const {data,error}=await db.from('product_images').delete().eq('id',pending.id).eq('product_id',pending.product_id).select('id').maybeSingle();if(error)throw error;state.images=state.images.filter(x=>x.id!==pending.id);lmRemovedPhotos=lmRemovedPhotos.filter(x=>x.id!==pending.id);}catch(error){failures.push('No se pudo quitar una foto: '+(error?.message||'error'));}}
 if(!failures.length)for(let slot=1;slot<=3;slot++){
   const input=button.closest('.modal')?.querySelector('#photo'+slot),file=input?.files?.[0];
   if(!file)continue;
   status.textContent='Subiendo foto '+slot+'…';
   try{
     await uploadProductImage(productId,file,slot);
     input.value='';
   }catch(error){
     const detail=error?.message||'No se pudo subir.';
     failures.push('Foto '+slot+': '+detail);
   }
 }
 if(failures.length){
   button.dataset.savedId=productId;
   status.textContent='El producto se guardó. '+failures.join(' ')+' Puedes reintentar las fotos.';
   const fields=button.closest('.modal')?.querySelectorAll('input:not([type=file]),select,textarea');
   fields?.forEach(input=>input.disabled=true);
   await Promise.allSettled([loadProducts(),loadInventory(),loadImages()]);
   renderView();
   return;
 }
 if(button.isConnected)closeModal(true);await Promise.all([loadProducts(),loadInventory(),loadImages()]);toast('Producto guardado');renderView()
}
function closeModal(force=false){if(!force&&byId('lmSaveProduct')?.disabled)return;lmReleasePhotoPreviews();lmRemovedPhotos=[];if(byId('modal'))byId('modal').innerHTML='';state.modal=''}

function render(){window.LMAppearance?.setAccount(state.user?.id||null);if(state.user&&!window.LM_RECOVERY?.active)lmClearPendingSignup();if(window.LM_RECOVERY?.active&&window.lmRecoveryRender)return window.lmRecoveryRender();if(!state.user)return authScreen();if(!state.profile)return profileSetup();shell()}
Object.assign(window,{state,inv,branch,imgs,go,renderView,lmOpenModelEditor,lmArchiveModel,lmChooseModelRemoval,lmDeleteModel,lmOpenArchived,lmRestoreModel,lmRemovePhoto,lmOpenNewVariant,lmAddColorRow,lmOpenColorPalette,lmToggleColorForm,lmToggleWholesale,lmUpdateProductSearch,lmJumpToCart,lmReviewImport,lmEditLotExpenses,lmSaveLotExpenses,lmOpenHistoricalReceipt,lmFilterSalesHistory,lmConfirmVoidSale,showLogin,showSignup,lmTogglePassword,lmShowEmailVerification,signIn,signUp,lmReloadSignupCities,logout,saveProfile,lmCreateWorkspace,lmOpenPhoto,lmRemoveExpense,lmInventoryExample,lmRetryInventory,openProduct,saveProduct,lmPreviewPricing,closeModal,addCart,changeQty,completeSale,openLastReceipt,openImport,saveImport,openImportItem,saveImportItem,receiveImport,openPurchaseReport,toggleCatalog,loadAll});
init();
