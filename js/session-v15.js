/* L&M V1.5 · Sesión persistente y cliente Supabase único */
(()=>{
  const cfg=window.LM_CONFIG||{};
  if(!window.supabase||!cfg.SUPABASE_URL||!cfg.SUPABASE_PUBLISHABLE_KEY)return;
  const originalCreate=window.supabase.createClient.bind(window.supabase);
  // Keep this tab working if the browser refuses persistent storage.
  const memory=new Map();
  let volatile=false;
  const storage={
    getItem(key){
      if(!volatile)try{
        const value=window.localStorage.getItem(key);
        if(value===null)memory.delete(key);else memory.set(key,value);
        return value;
      }catch{volatile=true}
      return memory.get(key)??null;
    },
    setItem(key,value){
      memory.set(key,value);
      if(!volatile)try{window.localStorage.setItem(key,value)}catch{volatile=true}
    },
    removeItem(key){
      memory.delete(key);
      if(!volatile)try{window.localStorage.removeItem(key)}catch{volatile=true}
    }
  };
  const authOptions={
    persistSession:true,
    autoRefreshToken:true,
    detectSessionInUrl:true,
    storage
  };
  const fragment=new URLSearchParams(location.hash.slice(1));
  const hint=fragment.get('type')==='recovery'||(fragment.has('error_code')&&fragment.has('error_description'));
  window.LM_RECOVERY={active:hint,checking:hint,ready:false};
  const shared=originalCreate(cfg.SUPABASE_URL,cfg.SUPABASE_PUBLISHABLE_KEY,{auth:authOptions});
  window.LM_DB=shared;
  // A recovery code must not create a normal, persistent app session.
  // Keep this client separate from app listeners and browser storage.
  window.lmCreateRecoveryAuth=()=>{
    const isolated=originalCreate(cfg.SUPABASE_URL,cfg.SUPABASE_PUBLISHABLE_KEY,{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'lm-recovery-ephemeral'}
    });
    return isolated.auth;
  };


  /* Evita tener dos clientes Auth compitiendo por la misma sesión. */
  window.supabase.createClient=(url,key,options={})=>{
    if(url===cfg.SUPABASE_URL&&key===cfg.SUPABASE_PUBLISHABLE_KEY)return shared;
    return originalCreate(url,key,options);
  };

  let refreshing=false;
  async function keepSessionAlive(){
    if(refreshing)return;
    refreshing=true;
    try{
      const {data,error}=await shared.auth.getSession();
      if(error)return;
      const session=data?.session;
      if(!session)return;
      const expires=(session.expires_at||0)*1000;
      if(!expires||expires-Date.now()<8*60*1000){
        await shared.auth.refreshSession();
      }
    }catch(e){
      console.warn('L&M session keepalive',e);
    }finally{refreshing=false}
  }

  window.addEventListener('focus',keepSessionAlive);
  window.addEventListener('pageshow',keepSessionAlive);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')keepSessionAlive()});
  setInterval(keepSessionAlive,4*60*1000);

  shared.auth.onAuthStateChange((event,session)=>{
    if(event==='PASSWORD_RECOVERY'&&session){window.LM_RECOVERY.active=true;window.LM_RECOVERY.checking=false;window.LM_RECOVERY.ready=true;window.dispatchEvent(new Event('lm:recovery'));}
    if(session){
      storage.setItem('lm_session_present','1');
      storage.setItem('lm_last_session_event',event||'SESSION');
    }else if(event==='SIGNED_OUT'){
      storage.removeItem('lm_session_present');
    }
  });
})();
