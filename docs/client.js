// Public snapshots survive reloads only inside the tab. Authenticated reads
// stay in memory, and code-based reads never enter this cache.
function makeReader(load,storage,clock=Date.now){
 const items=new Map(),pending=new Map()
 const prefix='ru:read:6:'
 const index=prefix+'keys'
 const maxAge=30*60*1000
 const isPublic=k=>k==='list'||/^(view|supporters):[1-9]\d*$/.test(k)
 const keyFor=(action,params)=>action+(params.id?':'+params.id:'')
 let saved=[]
 try{
  saved=JSON.parse(storage?.getItem(index)||'[]').filter(isPublic).slice(-12)
 }catch{}
 function storeKeys(){
  if(saved.length)storage?.setItem(index,JSON.stringify(saved))
  else storage?.removeItem(index)
 }
 function forget(key){
  items.delete(key)
  pending.delete(key)
  if(!isPublic(key))return
  try{
   storage?.removeItem(prefix+key)
   saved=saved.filter(k=>k!==key)
   storeKeys()
  }catch{}
 }
 function keepInMemory(key,entry){
  if(!items.has(key)&&items.size>=32)items.delete(items.keys().next().value)
  items.set(key,entry)
 }
 function set(key,data,stale=false){
  const entry={data,at:clock(),stale}
  keepInMemory(key,entry)
  if(!isPublic(key))return
  try{
   const value=JSON.stringify(entry)
   // Do not keep a superseded entry if the replacement exceeds the quota.
   storage?.removeItem(prefix+key)
   saved=saved.filter(k=>k!==key)
   if(value.length<=1200000){
    while(saved.length>=12)storage?.removeItem(prefix+saved.shift())
    storage?.setItem(prefix+key,value)
    saved.push(key)
   }
   storeKeys()
  }catch{}
 }
 function read(action,params={}){
  const key=keyFor(action,params)
  if(pending.has(key))return pending.get(key)
  const task=load(action,params).then(data=>{
   if(pending.get(key)===task)set(key,data)
   return data
  }).catch(e=>{
   if(pending.get(key)===task&&[401,403,404].includes(e.status))forget(key)
   throw e
  }).finally(()=>{if(pending.get(key)===task)pending.delete(key)})
  pending.set(key,task)
  return task
 }
 function peek(action,params={}){
  const key=keyFor(action,params)
  let entry=items.get(key)
  if(!entry&&isPublic(key)){
   try{
    const cached=JSON.parse(storage?.getItem(prefix+key)||'null')
    if(cached&&Number.isFinite(cached.at)&&
     (key==='list'?Array.isArray(cached.data?.topics):String(cached.data?.topic?.eventNo)===String(params.id))){
     entry={...cached,restored:true}
     keepInMemory(key,entry)
    }
   }catch{}
  }
  if(!entry)return
  const age=clock()-entry.at
  if(age<0||age>=(isPublic(key)?maxAge:15*60*1000)){forget(key);return}
  return {data:entry.data,stale:!!entry.stale||!!entry.restored||age>=5000}
 }
 // Make the next visit instant, then reconcile any concurrent changes with the server.
 function updateSupportCount(id,count){
  const data=peek('list')?.data
  if(!data?.topics.some(t=>t.id===id))return
  pending.delete('list')
  const topics=data.topics.map(t=>t.id===id?{...t,supporterCount:count}:t)
  topics.sort((a,b)=>b.supporterCount-a.supporterCount||b.eventNo-a.eventNo)
  set('list',{...data,topics},true)
 }
 function invalidate(action,params={}){
  forget(keyFor(action,params))
 }
 function clearPrivate(){
  for(const key of new Set([...items.keys(),...pending.keys()]))if(!isPublic(key))forget(key)
 }
 function invalidateTopic(id,eventNo){
  for(const action of ['manage','edit'])invalidate(action,{id})
  for(const action of ['view','supporters']){
   if(eventNo)invalidate(action,{id:eventNo})
   else for(const key of new Set([...saved,...items.keys(),...pending.keys()])){
    if(key.startsWith(action+':')&&(!items.has(key)||items.get(key).data.topic?.id===id))forget(key)
   }
  }
 }
 return {read,peek,invalidate,invalidateTopic,clearPrivate,set,updateSupportCount}
}
