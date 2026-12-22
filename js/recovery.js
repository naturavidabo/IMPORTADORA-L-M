/* Recuperación de una cuenta existente: correo, enlace de Supabase y cambio de clave. */
(()=>{
 const el=id=>document.getElementById(id);
 const auth=window.LM_DB.auth;
 const recovery=window.LM_RECOVERY;
 let passwordAuth=auth;
 const redirectTo='https://naturavidabo.github.io/IMPORTADORA-L-M/';
 const message=(id,text,error=false)=>{
   const node=el(id);if(!node)return;
   node.textContent=text;node.className=error?'notice lm-signup-error':'notice';
   node.setAttribute('role',error?'alert':'status');
 };
 function form(){
   if(!el('authBody'))authScreen(true);
   return el('authBody');
 }
 function openCodeEntry(email){
   form().innerHTML='<h2>Verifica tu correo</h2><form id="lmCodeForm"><p>Escribe el código completo del correo más reciente, sin quitar ningún dígito.</p><div class="field"><label for="lmRecoveryCode">Código de recuperación</label><input id="lmRecoveryCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}|[0-9]{8}" maxlength="8" title="Código completo de 6 u 8 dígitos" required></div><div id="lmCodeFeedback" role="status" aria-live="polite"></div><button type="submit" class="btn primary block" id="lmVerifyCode">Verificar código</button><button type="button" class="btn secondary block" id="lmDifferentEmail">Volver</button></form>';
   const input=el('lmRecoveryCode');
   input.focus();
   let verifying=false;
   el('lmDifferentEmail').onclick=()=>{if(!verifying)openRecovery(email)};
   el('lmCodeForm').onsubmit=async e=>{
     e.preventDefault();
     const token=input.value.trim(),button=el('lmVerifyCode');
     if(verifying)return;
     if(!/^(?:[0-9]{6}|[0-9]{8})$/.test(token)){message('lmCodeFeedback','Ingresa el código completo del correo más reciente.',true);return;}
     verifying=true;button.disabled=true;
     recovery.active=true;recovery.checking=true;recovery.ready=false;
     try{
       let verified;
       try{
         const singleUseAuth=window.lmCreateRecoveryAuth();
         const {data,error}=await singleUseAuth.verifyOtp({email,token,type:'recovery'});
         if(error||!data?.session?.user){
           recovery.active=false;recovery.checking=false;
           message('lmCodeFeedback',error?.status===429?'Demasiados intentos. Espera antes de volver a probar.':'Código incorrecto o vencido. Revisa el correo más reciente.',true);
           return;
         }
         verified=singleUseAuth;
       }catch{
         recovery.active=false;recovery.checking=false;
         message('lmCodeFeedback','No se pudo confirmar el resultado del código. Espera un momento antes de volver a intentarlo.',true);
         return;
       }
       passwordAuth=verified;recovery.checking=false;recovery.ready=true;
       try{renderRecovery()}catch{
         message('lmCodeFeedback','El código se aceptó, pero no pude abrir la pantalla. No solicites otro todavía.',true);
       }
     }finally{verifying=false;button.disabled=false}
   };
 }
 function openRecovery(prefill=''){
   const email=(typeof prefill==='string'&&prefill)||el('email')?.value?.trim()||'';
   form().innerHTML='<h2>Recupera tu contraseña</h2><form id="lmRecoveryRequest"><div class="field"><label for="lmRecoveryEmail">Correo de tu cuenta</label><input id="lmRecoveryEmail" type="email" autocomplete="email" required maxlength="254"></div><div id="lmRecoveryFeedback" role="status" aria-live="polite"></div><button id="lmRecoverySend" type="submit" class="btn primary block">Enviar correo de recuperación</button><button id="lmRecoveryUseCode" type="button" class="btn secondary block">Ya tengo un código</button><button id="lmRecoveryBack" type="button" class="btn secondary block">Volver a Ingresar</button></form>';
   const input=el('lmRecoveryEmail');input.value=email;input.focus();
   el('lmRecoveryUseCode').onclick=()=>{
     const value=input.value.trim();
     if(!value||!input.validity.valid){message('lmRecoveryFeedback','Escribe primero el correo de tu cuenta.',true);input.focus();return;}
     openCodeEntry(value);
   };
   el('lmRecoveryBack').onclick=()=>{if(recovery.active){void finish(false)}else showLogin()};
   el('lmRecoveryRequest').onsubmit=async e=>{
     e.preventDefault();
     const button=el('lmRecoverySend'),value=input.value.trim();
     if(button.disabled||!value||!input.validity.valid)return;
     button.disabled=true;button.textContent='Solicitando…';
     try{
       const {error}=await auth.resetPasswordForEmail(value,{redirectTo});
       if(error){message('lmRecoveryFeedback',error.status===429?'Se alcanzó el límite de envíos. Espera antes de volver a pedirlo.':'Supabase no aceptó el envío. Intenta más tarde.',true);return;}
       openCodeEntry(value);
     }catch{message('lmRecoveryFeedback','No se pudo contactar al servicio. Revisa tu conexión.',true)}
     finally{button.disabled=false;button.textContent='Enviar correo de recuperación'}
   };
 }
 async function finish(changed){
   try{
     const {error}=await passwordAuth.signOut({scope:'local'});
     if(error){message('lmResetFeedback',changed?'Contraseña actualizada. Cierra esta pestaña antes de volver a ingresar.':'No se pudo cerrar la sesión.',true);return;}
     passwordAuth=auth;recovery.active=false;recovery.ready=false;
     state.session=null;state.user=null;state.profile=null;
     authScreen();
     if(changed){
       const note=document.createElement('p');note.className='notice';note.setAttribute('role','status');note.textContent='Contraseña actualizada. Ingresa con la nueva.';
       el('authBody').prepend(note);
     }
   }catch{message('lmResetFeedback','No se pudo cerrar la sesión de recuperación.',true)}
 }
 function renderRecovery(){
   if(!recovery.active||(recovery.ready&&el('lmResetForm'))||(!recovery.ready&&el('lmCodeForm')))return;
   const body=form();
   if(!recovery.ready){
     body.innerHTML=recovery.checking?'<p class="notice">Verificando el enlace…</p>':'<p class="notice">El enlace no se pudo verificar o ya venció.</p><button type="button" class="btn primary block" id="lmRecoveryAgain">Pedir otro correo</button>';
     if(el('lmRecoveryAgain'))el('lmRecoveryAgain').onclick=openRecovery;
     return;
   }
   body.innerHTML='<h2>Elige tu contraseña nueva</h2><form id="lmResetForm"><div class="field"><label for="lmNewPassword">Contraseña nueva (mínimo 8 caracteres)</label><div id="lmRecoveryPasswordField"></div></div><div class="field"><label for="lmConfirmNewPassword">Repite la contraseña</label><div id="lmRecoveryConfirmField"></div></div><div id="lmResetFeedback" role="status" aria-live="polite"></div><button type="submit" class="btn primary block" id="lmResetApply">Guardar contraseña</button><button type="button" class="btn secondary block" id="lmResetCancel">Cancelar</button></form>';
   el('lmRecoveryPasswordField').innerHTML=lmPasswordField('lmNewPassword','new-password',true);
   el('lmRecoveryConfirmField').innerHTML=lmPasswordField('lmConfirmNewPassword','new-password',true);
   el('lmResetCancel').onclick=()=>{void finish(false)};
   el('lmResetForm').onsubmit=async e=>{
     e.preventDefault();
     const button=el('lmResetApply'),password=el('lmNewPassword').value,confirm=el('lmConfirmNewPassword').value;
     if(!recovery.ready||button.disabled)return;
     if(password.length<8||password!==confirm){message('lmResetFeedback','Usa al menos 8 caracteres y confirma la misma contraseña.',true);return;}
     button.disabled=true;
     try{
       const {error}=await passwordAuth.updateUser({password});
       if(error){message('lmResetFeedback',error.code==='same_password'?'Usa una contraseña distinta de la anterior.':'No se pudo guardar. Si el enlace venció, solicita otro.',true);return;}
       await finish(true);
     }catch{message('lmResetFeedback','No se pudo conectar para cambiar la contraseña.',true)}
     finally{button.disabled=false}
   };
 }
 window.lmOpenRecovery=openRecovery;window.lmRecoveryRender=renderRecovery;
 window.addEventListener('lm:recovery',renderRecovery);
 if(recovery.active)renderRecovery();
})();

