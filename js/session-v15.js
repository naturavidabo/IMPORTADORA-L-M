/* L&M V1.5 · Sesión persistente y cliente Supabase único */
(()=>{
  const cfg=window.LM_CONFIG||{};
  if(!window.supabase||!cfg.SUPABASE_URL||!cfg.SUPABASE_PUBLISHABLE_KEY)return;
  const originalCreate=window.supabase.createClient.bind(window.supabase);
  // Prefer the original store. If it is blocked, use a persistent
  // same-origin database before falling back to the current tab.
  const memory=new Map(),failed=new Set();
  const storeName='auth';
  let idb;
  let storageMode='none';
  const openDb=()=>idb??=new Promise((resolve,reject)=>{
    let request;
    try{request=window.indexedDB.open('lm-importadora-auth-v1',1)}
    catch(error){reject(error);return}
    const timeout=setTimeout(()=>reject(new Error('Auth storage unavailable')),1200);
    request.onupgradeneeded=()=>request.result.createObjectStore(storeName);
    request.onsuccess=()=>{clearTimeout(timeout);resolve(request.result)};
    request.onerror=request.onblocked=()=>{clearTimeout(timeout);reject(request.error||new Error('Auth storage unavailable'))};
  });
  async function dbOp(operation,key,value){
    const database=await openDb();
    return new Promise((resolve,reject)=>{
      const reading=operation==='getItem';
      const tx=database.transaction(storeName,reading?'readonly':'readwrite'),store=tx.objectStore(storeName);
      const req=reading?store.get(key):operation==='setItem'?store.put(value,key):store.delete(key);
      tx.oncomplete=()=>resolve(req.result??null);
      tx.onabort=tx.onerror=()=>reject(tx.error||new Error('Auth storage operation failed'));
    });
  }
  const backends=[
    ['local',async (op,key,value)=>window.localStorage[op](key,value)],
    ['device',dbOp],
    ['tab',async (op,key,value)=>window.sessionStorage[op](key,value)]
  ];
  const safeKey=key=>'lm-importadora:'+key;
  const storage={
    async getItem(key){
      const previous=memory.get(key);
      for(const [mode,method] of backends){
        if(failed.has(mode))continue;
        try{
          const value=await method('getItem',mode==='local'?key:safeKey(key));
          if(value!==null){memory.set(key,value);return value}
        }catch{failed.add(mode)}
      }
      return storageMode==='memory' ? previous??null : null;
    },
    async setItem(key,value){
      memory.set(key,value);
      for(const [mode,method] of backends){
        if(failed.has(mode))continue;
        try{
          await method('setItem',mode==='local'?key:safeKey(key),value);
          storageMode=mode;
          // Clear a copy left by an earlier storage fallback.
          for(const [other,remove] of backends){
            if(other===mode||failed.has(other)||(!idb&&other==='device'))continue;
            try{await remove('removeItem',other==='local'?key:safeKey(key))}
            catch{failed.add(other)}
          }
          return;
        }catch{failed.add(mode)}
      }
      storageMode='memory';
    },
    async removeItem(key){
      memory.delete(key);
      for(const [mode,method] of backends){
        try{await method('removeItem',mode==='local'?key:safeKey(key))}
        catch{failed.add(mode)}
      }
    }
  };
  window.lmSessionStorageMode=()=>storageMode;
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

  });
})();
