import {api,digest} from './api.mjs'
import {Buffer} from 'node:buffer'
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const origin='https://rightsunion.github.io'
const base=Deno.env.get('SUPABASE_URL')+'/rest/v1/'
async function query(path:string,method='GET',data?:unknown,range?:number){
 const headers=new Headers({'Content-Type':'application/json',apikey:secret,Authorization:'Bearer '+secret,Prefer:'return=representation'})
 if(range!==undefined)headers.set('Range',range+'-'+(range+199))
 const r=await fetch(base+path,{method,headers,body:data?JSON.stringify(data):undefined})
 if(r.status===409)throw Object.assign(Error('该链接已收录'),{status:409})
 if(!r.ok)throw Error('database')
 return r.json()
}
async function readPages(path:string,unpack:(row:any)=>any){
 const rows=[]
 while(true){
  const page=await query(path,'GET',undefined,rows.length)
  for(const r of page)rows.push(unpack(r))
  if(page.length<200)return rows
 }
}
// Supabase Auth handles password storage. Only this function can create the
// internal username mapping. Never send Auth admin tokens to a browser.
const authBase=Deno.env.get('SUPABASE_URL')+'/auth/v1/'
async function authCall(path:string,body:object,method='POST'){
 const r=await fetch(authBase+path,{method,headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(body)})
 const data=await r.json()
 if(r.status===429)throw Object.assign(Error('操作过于频繁，请稍后再试'),{status:429})
 if(!r.ok){
  if(data.error_code==='invalid_credentials')return null
  if(data.error_code==='email_exists'||data.error_code==='user_already_exists')throw Object.assign(Error('用户名已被使用'),{status:409})
  if(data.error_code==='weak_password')throw Object.assign(Error('密码强度不足'),{status:400})
  throw Error('Auth service unavailable')
 }
 return data
}
const alias=async(name:string)=>(await digest('rightsunion:'+name)).slice(0,48)+'@accounts.rightsunion.invalid'
const auth={
 superadmin:Deno.env.get('SUPERADMIN_ID'),
 async create(name:string,password:string){
  await authCall('admin/users',{email:await alias(name),password,email_confirm:true,app_metadata:{ru_name:name}})
 },
 async login(name:string,password:string){
  const result=await authCall('token?grant_type=password',{email:await alias(name),password})
  if(!result?.user||result.user.app_metadata?.ru_name!==name)return null
  // The client receives only the shorter, revocable site session.
  const logout=await fetch(authBase+'logout?scope=local',{method:'POST',headers:{apikey:secret,Authorization:'Bearer '+result.access_token}})
  await logout.body?.cancel()
  return result.user.id
 },
 async update(uid:string,password:string){await authCall('admin/users/'+uid,{password},'PUT')}
}
const bucket='topic-media'
const storage=Deno.env.get('SUPABASE_URL')+'/storage/v1'
const serviceHeaders={apikey:secret,Authorization:'Bearer '+secret}
let ready=false
async function ensureBucket(){
 if(ready)return
 const uri=storage+'/bucket/'+bucket
 let response=await fetch(uri,{headers:serviceHeaders})
 if(!response.ok){
  await response.body?.cancel()
  const created=await fetch(storage+'/bucket',{method:'POST',headers:{...serviceHeaders,'Content-Type':'application/json'},
   body:JSON.stringify({id:bucket,name:bucket,public:false,file_size_limit:2097152,allowed_mime_types:['image/jpeg','image/png']})})
  await created.body?.cancel()
  response=await fetch(uri,{headers:serviceHeaders})
 }
 if(!response.ok||(await response.json()).public!==false)throw Error('Private media bucket unavailable')
 ready=true
}
// All incoming material remains in a private bucket, including published tips.
// Readers go through the current moderation check on every attachment request.
const tipBucket='ru-tip-attachments'
const tipMime:Record<string,string>={pdf:'application/pdf',jpg:'image/jpeg',png:'image/png'}
let tipReady=false
let cleanupAfter=0
async function ensureTipBucket(){
 if(tipReady)return
 const uri=storage+'/bucket/'+tipBucket
 let response=await fetch(uri,{headers:serviceHeaders})
 if(!response.ok){
  await response.body?.cancel()
  const created=await fetch(storage+'/bucket',{method:'POST',headers:{...serviceHeaders,'Content-Type':'application/json'},
   body:JSON.stringify({id:tipBucket,name:tipBucket,public:false,file_size_limit:2097152,allowed_mime_types:Object.values(tipMime)})})
  await created.body?.cancel()
  response=await fetch(uri,{headers:serviceHeaders})
 }
 if(!response.ok||(await response.json()).public!==false)throw Error('Private attachment bucket unavailable')
 tipReady=true
}
async function expireLooseUploads(){
 // Wait an extra hour past the submission window so a finalizing request cannot race cleanup.
 const before=new Date(Date.now()-25*3600000).toISOString()
 const stale=await query('ru_records?kind=eq.tipAsset&state=eq.staged&added=lt.'+before+'&select=data&limit=30')
 for(const {data:f} of stale){
  const tip=await db.tip(f.topicId,f.parent)
  if(tip?.attachments?.some((a:{key:string})=>a.key===f.id)){
   await query('ru_records?kind=eq.tipAsset&id=eq.'+f.id,'PATCH',{state:'attached'})
  }else await db.dropAssets(f.topicId,[{key:f.id,ext:f.ext}])
 }
}
const db={
 async newsItem(id:string,row:string){
  const params=new URLSearchParams({kind:'eq.news',topic:'eq.'+id,id:'eq.'+row,select:'data,state'})
  const [r]=await query('ru_records?'+params)
  return r&&{...r.data,state:r.state}
 },
 async changeNews(id:string,kind:string,old:any,next:any){
  const params=new URLSearchParams({kind:'eq.'+kind,topic:'eq.'+id,id:'eq.'+old.id,state:old.state?'eq.'+old.state:'is.null'})
  return (await query('ru_records?'+params,'PATCH',{state:next.state,data:next})).length===1
 },
 publicTopics(){
  // Page on a stable key. Support totals may change between database reads.
  return readPages('ru_topic_feed?select=data,supporter_count&order=id.asc',
    r=>({...r.data,supporterCount:r.supporter_count}))
 },
 async publicTopic(number:string){
  const filters=new URLSearchParams({kind:'eq.topic',state:'eq.approved','data->>eventNo':'eq.'+number,select:'data,state'})
  const [r]=await query('ru_records?'+filters)
  return r&&{...r.data,state:r.state}
 },
 async supporters(id:string,limit:number|null){
  // Only select the public fields. The topic page needs one page and the count.
  const filters=new URLSearchParams({kind:'eq.support',topic:'eq.'+id,'data->>visible':'eq.true',
    select:'id,nick:data->>nick,job:data->>job,message:data->>message,priority:data->priority',
    order:'data->priority.desc.nullslast,added.desc,id.asc'})
  const rows:any[]=[]
  const take=limit??200
  const path=base+'ru_records?'+filters
  while(true){
   const r=await fetch(path,{headers:{...serviceHeaders,Prefer:'count=exact',Range:rows.length+'-'+(rows.length+take-1)}})
   if(!r.ok)throw Error('supporter list unavailable')
   const page=await r.json()
   rows.push(...page)
   const count=Number(r.headers.get('content-range')?.split('/')[1])
   if(!page.length||page.length<take)return {rows,count:rows.length}
   if(Number.isSafeInteger(count)&&count>=0&&(limit!==null||rows.length>=count))return {rows,count}
  }
 },
 async pinSupport(id:string,row:string,priority:number){
  const filters=new URLSearchParams({kind:'eq.support',topic:'eq.'+id,id:'eq.'+row,'data->>visible':'eq.true'})
  const path='ru_records?'+filters
  const [record]=await query(path+'&select=data')
  if(!record)return false
  const data=record.data
  if(priority)data.priority=priority
  else delete data.priority
  return (await query(path,'PATCH',{data})).length===1
 },
 async putTip(key:string,ext:string,bytes:Uint8Array<ArrayBuffer>){
  await ensureTipBucket()
  const r=await fetch(storage+'/object/'+tipBucket+'/'+key+'.'+ext,{method:'POST',headers:{...serviceHeaders,'Content-Type':tipMime[ext],'x-upsert':'true'},body:bytes})
  if(!r.ok)throw Object.assign(Error('附件上传失败，请重试'),{status:502})
  await r.body?.cancel()
  if(Date.now()>cleanupAfter){
   cleanupAfter=Date.now()+300000
   const runtime=(globalThis as any).EdgeRuntime
   if(runtime?.waitUntil)runtime.waitUntil(expireLooseUploads().catch(()=>console.error('Unable to clear unused uploads')))
  }
 },
 async readTip(key:string,ext:string){
  const r=await fetch(storage+'/object/authenticated/'+tipBucket+'/'+key+'.'+ext,{headers:serviceHeaders})
  if(!r.ok)throw Object.assign(Error('无法读取附件'),{status:502})
  const bytes=new Uint8Array(await r.arrayBuffer())
  return Buffer.from(bytes).toString('base64')
 },
 async tipAssets(id:string,keys:string[]){
  const rows=await query('ru_records?kind=eq.tipAsset&topic=eq.'+id+'&id=in.('+keys.join(',')+')&select=data')
  return rows.map((r:any)=>r.data)
 },
 async tip(id:string,row:string){
  const [r]=await query('ru_records?kind=eq.tip&topic=eq.'+id+'&id=eq.'+row+'&select=data,state')
  return r&&{...r.data,state:r.state}
 },
 async tipByCode(id:string,hash:string){
  const filters=new URLSearchParams({kind:'eq.tip',topic:'eq.'+id,'data->>editHash':'eq.'+hash,select:'data,state',limit:'2'})
  const rows=await query('ru_records?'+filters)
  if(rows.length===1)return {...rows[0].data,state:rows[0].state}
 },
 async replaceTip(id:string,old:any,next:any){
  const filters=new URLSearchParams({kind:'eq.tip',topic:'eq.'+id,id:'eq.'+old.id,
   state:old.state?'eq.'+old.state:'is.null',
   'data->>version':old.version?'eq.'+old.version:'is.null'})
  const rows=next?await query('ru_records?'+filters,'PATCH',{state:next.state,data:next})
   :await query('ru_records?'+filters,'DELETE')
  return rows.length===1
 },
 async dropAssets(id:string,items:{key:string,ext:string}[]){
  if(!items.length)return
  const prefixes=items.map(a=>a.key+'.'+a.ext)
  const r=await fetch(storage+'/object/'+tipBucket,{method:'DELETE',headers:{...serviceHeaders,'Content-Type':'application/json'},body:JSON.stringify({prefixes})})
  if(!r.ok){
   await query('ru_records?kind=eq.tipAsset&topic=eq.'+id+'&id=in.('+items.map(a=>a.key).join(',')+')','PATCH',{state:'staged'})
   throw Error('File removal pending')
  }
  await r.body?.cancel()
  await query('ru_records?kind=eq.tipAsset&topic=eq.'+id+'&id=in.('+items.map(a=>a.key).join(',')+')','DELETE')
 },

 async upload(key:string,ext:string,bytes:Uint8Array<ArrayBuffer>){
  await ensureBucket()
  const r=await fetch(storage+'/object/'+bucket+'/'+key,{method:'POST',headers:{...serviceHeaders,'Content-Type':ext==='png'?'image/png':'image/jpeg','x-upsert':'true'},body:bytes})
  if(!r.ok)throw Object.assign(Error('图片上传失败，请重试'),{status:502})
  await r.body?.cancel()
 },
 async sign(paths:string[]){
  const urls:Record<string,string>={}
  for(let i=0;i<paths.length;i+=80){
   const group=paths.slice(i,i+80)
   const r=await fetch(storage+'/object/sign/'+bucket,{method:'POST',headers:{...serviceHeaders,'Content-Type':'application/json'},body:JSON.stringify({paths:group,expiresIn:3600})})
   if(!r.ok)throw Error('Image signing failed')
   for(const x of await r.json())if(x.signedURL)urls[x.path]=storage+x.signedURL
  }
  return urls
 },
 async replaceTopic(old:any,next:any){
  const queryParts=new URLSearchParams({id:'eq.'+old.id,kind:'eq.topic',state:'eq.'+old.state,
   'data->>version':old.version?'eq.'+old.version:'is.null'})
  const data={...next,version:crypto.randomUUID()}
  return (await query('ru_records?'+queryParts,'PATCH',{state:data.state,data})).length===1
 },

 async limit(action:string,ip:string,quota:number){
  const minute=Math.floor(Date.now()/60000)
  const bucket=await digest(secret+minute+':'+ip+':'+action)
  if(!await query('rpc/ru_limit','POST',{bucket,quota}))throw Object.assign(Error('操作过于频繁，请稍后再试'),{status:429})
 },
 async add(kind:string,topic:string,data:any){await query('ru_records','POST',{kind,topic,id:data.id,state:data.state||null,data})},
 async list(kind:string,topic?:string,state?:string,owner?:string){
  const parts=new URLSearchParams({kind:'eq.'+kind,select:'data,state',order:'added.desc,id.asc'})
  if(owner)parts.set('data->>owner','eq.'+owner)
  if(topic)parts.set('topic','eq.'+topic)
  if(state)parts.set('state','eq.'+state)
  return readPages('ru_records?'+parts,r=>({...r.data,...(r.state?{state:r.state}:{})}))
 },
 async file(id:string,row:string){
  const [r]=await query('ru_records?kind=eq.file&topic=eq.'+id+'&id=eq.'+row+'&select=data')
  return r?.data
 },
 async start(s:any){
  await query('ru_records?kind=eq.session&state=lt.'+Date.now(),'DELETE')
  await query('ru_records','POST',{kind:'session',topic:s.uid,id:s.id,state:String(s.expires),data:{id:s.id,name:s.name,uid:s.uid}})
 },
 async touch(sid:string,expires:number){
  return (await query('ru_records?kind=eq.session&id=eq.'+sid+'&state=gt.'+Date.now(),'PATCH',{state:String(expires)})).length===1
 },
 async end(sid:string){await query('ru_records?kind=eq.session&id=eq.'+sid,'DELETE')},
 async endAll(uid:string){await query('ru_records?kind=eq.session&topic=eq.'+uid,'DELETE')},
 async get(id:string,kind='topic'){
  const [r]=await query('ru_records?kind=eq.'+kind+'&id=eq.'+id+'&select=data,state')
  return r&&{...r.data,state:r.state,...(kind==='session'?{expires:Number(r.state)}:{})}
 },
 async remove(kind:string,id:string,row:string){
  if(!/^[a-f0-9-]{32,64}$/.test(row))throw Error('invalid')
  await query('ru_records?kind=eq.'+kind+'&topic=eq.'+id+'&id=eq.'+row,'DELETE')
 }
}
Deno.serve(api(db,auth,origin,Deno.env.get('CONTACT_KEY_V1')))
