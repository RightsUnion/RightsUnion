import {newsService} from './news.mjs'
const enc = new TextEncoder()
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('')
const newSession = () => hex(crypto.getRandomValues(new Uint8Array(32)))
export const digest = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))))
const fail = (status,message) => { throw Object.assign(new Error(message),{status}) }
const check = (v, msg='请检查填写内容')=>{ if(!v) fail(400,msg) }
function text(x,max=200,required=false){
  const s=typeof x==='string'?x.trim():''
  check(s.length<=max && (!required||s),'有必填项为空或内容过长')
  return s
}
const date = x=>{
  check(typeof x==='string' && /^\d{4}-\d\d-\d\d$/.test(x) && !isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x),'日期无效')
  return x
}
function url(value){
  let u
  try{ u=new URL(text(value,1500,true)) }catch{ fail(400,'请提供完整的原文网址') }
  check(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password,'请使用 HTTP 或 HTTPS 网址')
  u.hash=''
  return u.href
}
function topic(t){
  const {id,title,day,story,request,source,created,coverCaption,eventNo}=t
  return {id,title,day,story,request,source,created,coverCaption,eventNo}
}
function normalizeOps(ops){
  check(Array.isArray(ops)&&ops.length<=1500,'正文格式过多，请分段')
  return ops.map(op=>{
    check(typeof op?.insert==='string'&&op.insert.length>0,'正文仅支持文字，图片请用图片栏添加')
    const a=op.attributes||{},attributes={}
    for(const k of ['bold','italic','underline','strike','blockquote'])if(a[k]===true)attributes[k]=true
    if([2,3].includes(a.header))attributes.header=a.header
    if(['ordered','bullet'].includes(a.list))attributes.list=a.list
    if(['center','right'].includes(a.align))attributes.align=a.align
    if(a.link)attributes.link=url(a.link)
    return Object.keys(attributes).length?{insert:op.insert,attributes}:{insert:op.insert}
  })
}
const imageKey=k=>{
  check(typeof k==='string'&&/^[a-f0-9]{64}\.(jpg|png)$/.test(k),'图片编号无效')
  return k
}
function content(b){
  const cover=b.cover?imageKey(b.cover):null
  const fields={title:text(b.title,80,true),day:date(b.day),request:text(b.request,1200),source:b.source?url(b.source):'',cover,coverCaption:cover?text(b.coverCaption,120):''}
  if(b.blocks===undefined)return {...fields,story:text(b.story,4000,true)}
  check(Array.isArray(b.blocks)&&b.blocks.length<=40,'正文最多 40 个区块')
  const blocks=b.blocks.map(block=>{
    if(block?.type==='text')return {type:'text',ops:normalizeOps(block.ops)}
    check(block?.type==='photos'&&Array.isArray(block.images)&&[1,2].includes(block.images.length),'请补全图片')
    return {type:'photos',images:block.images.map(imageKey),caption:text(block.caption,180),narrow:block.images.length===1&&block.narrow===true}
  })
  const story=blocks.filter(block=>block.type==='text').map(block=>block.ops.map(op=>op.insert).join('')).join('\n').trim()
  check(story.length>0&&story.length<=30000,'请填写正文，最多 3 万字')
  check(blocks.flatMap(block=>block.images||[]).length<=16,'正文最多 16 张图片')
  return {...fields,blocks,story}
}
function setCoverPreview(next,b){
 if(next.coverPreview?.key!==next.cover)delete next.coverPreview
 if(!b.preview)return
 check(next.cover&&b.cover===next.cover&&typeof b.preview==='string'&&b.preview.length<=24576&&
   /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(b.preview),'封面预览图无效')
 next.coverPreview={key:next.cover,data:b.preview}
}
function imageKeys(t){
 return [...new Set([t.cover,...(t.blocks||[]).flatMap(block=>block.images||[])].filter(Boolean))]
}
async function verifyImages(db,data,uid){
 for(const key of imageKeys(data)){
  const row=await db.get(key,'media')
  check(row?.owner===uid,'只能使用自己上传的图片')
 }
}
async function withImages(db,rows,detail=false){
 const paths=[...new Set(rows.flatMap(row=>detail?imageKeys(row):[row.cover]).filter(Boolean))]
 const urls=paths.length?await db.sign(paths):{}
 return rows.map((t,index)=>{
  const result={...topic(t),cover:t.cover||null}
  if(detail)result.blocks=t.blocks
  // The publisher creates the small rendition from the image being approved.
  // Never use an older rendition on a replacement cover or on a different draft.
  if((detail||index===0)&&t.cover&&t.coverPreview?.key===t.cover&&urls[t.cover]){
    result.preview=t.coverPreview.data
  }
  result.images={}
  for(const key of imageKeys(result))result.images[key]=urls[key]
  return result
 })
}
async function uploadMedia(db,b,uid){
 const prefix={jpg:'/9j/',png:'iVBORw0KGgo'}
 check(Object.hasOwn(prefix,b.ext)&&typeof b.file==='string'&&b.file.startsWith(prefix[b.ext])&&/^[A-Za-z0-9+/]+={0,2}$/.test(b.file),'只支持 JPG 和 PNG')
 const bytes=bytes64(b.file)
 check(bytes.length<=2097152,'图片超过 2 MB')
 const id=await digest(uid+':'+b.file)+'.'+b.ext
 const row=await db.get(id,'media')
 if(!row){
  await db.upload(id,b.ext,bytes)
  try{await db.add('media',uid,{id,owner:uid,created:now()})}catch(e){if(e.status!==409)throw e}
 }
 const links=await db.sign([id])
 check(links[id],'图片暂时无法读取，请重试')
 return {key:id,src:links[id]}
}

function supporter(s){
  return {id:s.id,nick:s.nick,job:s.job||'',message:s.message||'',priority:s.priority||0}
}
async function publicSupport(db,id,all=false){
  const {rows,count}=await db.supporters(id,all?null:30)
  return {count,supporters:(all?rows:rows.slice(0,30)).map(supporter)}
}
const maxFiles=10
function tipNote(value){
  const note=text(value,3000)
  return /[^\s\p{Cf}]/u.test(note)?note:''
}
const emptyTip='请输入投稿内容或上传附件'
const maxBytes=2*1024*1024
const uploadTTL=24*3600*1000

function attachmentBytes(ext,file){
  const prefix={png:'iVBORw0KGgo',jpg:'/9j/',pdf:'JVBERi0'}
  check(Object.hasOwn(prefix,ext)&&typeof file==='string'&&file.length<=2796204&&file.startsWith(prefix[ext])&&/^[A-Za-z0-9+/]+={0,2}$/.test(file),'附件须为 JPG、PNG 或 PDF')
  let bytes
  try{bytes=bytes64(file)}catch{fail(400,'无法读取附件')}
  check(bytes.length>0&&bytes.length<=maxBytes,'每个附件不能超过 2 MB')
  return bytes
}
async function submissionId(topicId,nonce){
  check(typeof nonce==='string'&&/^[a-f0-9]{64}$/.test(nonce),'请重新选择附件')
  return digest('tip:'+topicId+':'+nonce)
}
const codeAlphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const badCode=()=>fail(403,'修改码不正确，或投稿已删除')
function normalizeCode(raw){
  if(typeof raw!=='string'||raw.length>96)badCode()
  const normalized=raw.normalize('NFKC').replace(/[\s-]/g,'').toUpperCase()
  if(normalized.length!==28||[...normalized].some(c=>!codeAlphabet.includes(c)))badCode()
  return normalized
}
const codeDigest=(topicId,code)=>digest('tip-edit-v1:'+topicId+':'+normalizeCode(code))

// A browser keeps its random submission nonce in memory until it receives a
// receipt. A retry can reproduce that receipt without persisting a cleartext code.
// The public row ID alone is never sufficient to reproduce it.
async function issueCode(keyHex,topicId,nonce,version){
  if(!keyHex||!/^[0-9a-f]{64}$/.test(keyHex))fail(503,'修改码服务暂不可用')
  const key=await crypto.subtle.importKey('raw',enc.encode(keyHex),'HKDF',false,['deriveBits'])
  const bits=await crypto.subtle.deriveBits({
    name:'HKDF',hash:'SHA-256',salt:enc.encode(nonce),
    info:enc.encode('rightsunion/submission/v1/'+topicId+'/'+version)
  },key,224)
  const value=Array.from(new Uint8Array(bits),n=>codeAlphabet[n&31]).join('')
  return value.match(/.{4}/g).join('-')
}

async function authorTip(db,b,lookup=false){
  const hash=await codeDigest(b.id,b.code)
  const tip=await db.tipByCode(b.id,hash)
  if(!tip||!tip.version||tip.editHash!==hash||((!lookup||b.row!==undefined)&&b.row!==tip.id))badCode()
  if(!lookup&&b.version!==tip.version)fail(409,'投稿已更新，请重新输入修改码')
  return tip
}

async function stageAttachment(db,b,editing){
  const batch=await submissionId(b.id,b.nonce)
  const parent=editing?editing.id:batch
  const ext=text(b.ext,4,true)
  const bytes=attachmentBytes(ext,b.file)
  // A replacement is independent of the old objects, including after a failed edit.
  const scope=editing?parent+':'+editing.version+':'+batch:parent
  const key=await digest(scope+':'+b.file)
  const old=await db.get(key,'tipAsset')
  if(old&&Date.now()-Date.parse(old.created)<uploadTTL)return {key}
  check(!old,'附件已过期，请重新选择')
  await db.putTip(key,ext,bytes)
  const asset={id:key,parent,topicId:b.id,ext,size:bytes.length,created:now(),state:'staged'}
  if(editing){asset.batch=batch;asset.version=editing.version}
  try{await db.add('tipAsset',b.id,asset)}catch(e){if(e.status!==409)throw e}
  return {key}
}
async function submittedFiles(db,b,parent,editing=null){
  const refs=b.assets===undefined?[]:b.assets
  check(Array.isArray(refs)&&refs.length<=maxFiles&&new Set(refs).size===refs.length,'最多上传 10 个不同附件')
  if(!refs.length)return []
  check(refs.every(key=>typeof key==='string'&&/^[a-f0-9]{64}$/.test(key)),'无效的附件')
  const batch=await submissionId(b.id,b.nonce)
  const assets=await db.tipAssets(b.id,refs)
  return refs.map(key=>{
    const a=assets.find(r=>r.id===key&&r.parent===parent&&r.topicId===b.id)
    check(a&&Date.now()-Date.parse(a.created)<uploadTTL,'附件已失效，请重新添加')
    check(editing?a.batch===batch&&a.version===editing.version:!a.batch&&batch===parent,'附件与投稿不匹配')
    return {key,ext:a.ext,size:a.size}
  })
}
async function saveTip(db,b,keyHex){
  const {id}=b
  const audience=b.audience===undefined?'private':b.audience
  check(['public','private'].includes(audience),'请选择投稿范围')
  const nonce=b.nonce??newSession()
  const parent=await submissionId(id,nonce)
  const tip={id:parent,note:tipNote(b.note),created:now(),audience,state:audience==='public'?'pending':'private',version:crypto.randomUUID()}
  tip.attachments=await submittedFiles(db,b,parent)
  check(tip.note||tip.attachments.length||b.file,emptyTip)
  const editCode=await issueCode(keyHex,id,nonce,tip.version)
  tip.editHash=await codeDigest(id,editCode)
  // Older clients submit a single private file inline.
  if(b.file){
    check(audience==='private'&&b.nonce===undefined&&!tip.attachments.length)
    const ext=text(b.ext,4)
    attachmentBytes(ext,b.file)
    tip.ext=ext
    await db.add('file',id,{id:await digest(parent),content:b.file})
  }
  try{await db.add('tip',id,tip)}catch(e){
    if(e.status!==409)throw e
    const existing=await db.tip(id,parent)
    if(!existing?.editHash||existing.audience!==audience||existing.note!==tip.note||
       existing.attachments?.map(a=>a.key).join()!==tip.attachments.map(a=>a.key).join())fail(409,'该投稿已提交，请刷新后查看')
    const retryCode=await issueCode(keyHex,id,nonce,existing.version)
    if(existing.editHash!==await codeDigest(id,retryCode))fail(409,'投稿已修改，不能重复提交')
    return {ok:true,state:existing.state,editCode:retryCode}
  }
  return {ok:true,state:tip.state,editCode}
}
function tipForDisplay(tip,withVersion=false){
  const files=[...(tip.ext?[{ext:tip.ext}]:[]),...(tip.attachments||[])]
  const result={id:tip.id,note:tip.note,created:tip.created,
    state:tip.audience==='public'?tip.state:'private',editable:!!(tip.editHash&&tip.version),
    attachments:files.map(a=>({ext:a.ext,size:a.size}))}
  if(withVersion)result.version=tip.version||''
  if(tip.updated)result.updated=tip.updated
  return result
}
function published(tip){
  return tip?.audience==='public'&&tip.state==='approved'
}
function tipKey(row){
  check(typeof row==='string'&&/^(?:[0-9a-f]{64}|[a-f0-9-]{36})$/.test(row),'投稿编号无效')
  return row
}
async function readAttachment(db,b,isPublic,owned=null){
  const tip=owned||await db.tip(b.id,tipKey(b.row))
  if(!tip||(isPublic&&!published(tip)))fail(404,'附件不存在或未公开')
  const index=b.index??0
  check(Number.isInteger(index)&&index>=0&&index<maxFiles)
  if(tip.ext&&!isPublic&&index===0){
    const file=await db.file(b.id,await digest(tip.id))
    if(file)return {ext:tip.ext,content:file.content}
  }
  const asset=tip.attachments?.[index-(tip.ext?1:0)]
  if(!asset)fail(404,'附件不存在')
  return {ext:asset.ext,content:await db.readTip(asset.key,asset.ext)}
}
const tipConflict=()=>fail(409,'投稿已变化，请刷新后重试')
async function moderateTip(db,b){
  const tip=await db.tip(b.id,tipKey(b.row))
  if(!tip)fail(404,'投稿不存在')
  if(tip.audience!=='public')fail(403,'仅管理员可见的投稿不能公开')
  if((tip.version||'')!==(b.version??''))tipConflict()
  const allowed=tip.state==='pending'?['approved','rejected']:tip.state==='approved'?['withdrawn']:[]
  if(!allowed.includes(b.state)||!await db.replaceTip(b.id,tip,{...tip,state:b.state}))tipConflict()
  return {ok:true,state:b.state}
}
async function discardFiles(db,id,tip,removed,removeInline){
  // The row is already updated. Never undo a deletion if Storage is offline.
  try{
    if(removeInline)await db.remove('file',id,await digest(tip.id))
    if(removed.length)await db.dropAssets(id,removed)
  }catch{console.error('Unable to finish attachment cleanup')}
}
async function deleteTip(db,id,tip){
  if(!await db.replaceTip(id,tip,null))tipConflict()
  await discardFiles(db,id,tip,tip.attachments||[],!!tip.ext)
  return {ok:true}
}
async function reviseTip(db,b,tip){
  check(b.audience===undefined||b.audience===tip.audience,'不能更改投稿的公开范围')
  check(!b.file,'请使用附件上传功能')
  const note=tipNote(b.note)
  const old=tip.attachments||[]
  const offset=tip.ext?1:0
  const count=offset+old.length
  const keep=b.keep===undefined?Array.from({length:count},(_,i)=>i):b.keep
  check(Array.isArray(keep)&&keep.length<=count&&keep.every((i,n)=>Number.isInteger(i)&&i>=0&&i<count&&(!n||i>keep[n-1])),'请重新选择要保留的附件')
  const added=await submittedFiles(db,b,tip.id,tip)
  check(note||keep.length||added.length,emptyTip)
  check(keep.length+added.length<=maxFiles,'最多上传 10 个附件')
  if(note===tip.note&&keep.length===count&&!added.length)return {ok:true,state:tip.state,changed:false}
  const next={...tip,note,updated:now(),version:crypto.randomUUID(),state:tip.audience==='public'?'pending':'private'}
  next.attachments=old.filter((a,i)=>keep.includes(i+offset)).concat(added)
  if(tip.ext&&!keep.includes(0))delete next.ext
  if(!await db.replaceTip(b.id,tip,next))tipConflict()
  await discardFiles(db,b.id,tip,old.filter((a,i)=>!keep.includes(i+offset)),tip.ext&&!next.ext)
  return {ok:true,state:next.state,changed:true}
}

const denied=()=>fail(403,'没有操作权限')
const now=()=>new Date().toISOString()

const quotas={setNewsWatch:6,syncNews:4,publishNews:30,newsTick:120,supporters:90,pinSupport:30,ownTip:12,reviseTip:8,deleteTip:6,ownAttachment:30,tipUpload:30,publicAttachment:60,moderateTip:30,uploadMedia:25,edit:40,revise:5,list:120,view:120,apply:4,support:12,tip:4,collect:8,previewNews:8,
  manage:30,queue:30,decide:30,download:20,news:20,remove:15,
  register:4,login:12,logout:30,me:60,mine:30,password:4}
const publicActions=new Set(['list','view','supporters','support','tip','tipUpload','publicAttachment','ownTip','reviseTip','deleteTip','ownAttachment'])
const reviewActions=new Set(['queue','decide','previewNews'])
const idleTime=15*60*1000
function password(value){
  check(typeof value==='string'&&value.trim().length>=10&&enc.encode(value).length<=72,'密码至少 10 个字符，最多 72 字节')
  return value
}
function username(value){
  const name=text(value,32,true).normalize('NFKC').toLowerCase()
  check(/^[a-z0-9_\p{Script=Han}-]{3,32}$/u.test(name),'用户名需为 3–32 个汉字、字母、数字、下划线或短横线')
  return name
}
function authError(){fail(401,'请重新登录')}

const b64=buf=>btoa(String.fromCharCode(...new Uint8Array(buf)))
const bytes64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))

function vault(keyHex){
  let key
  function load(){
    if(!keyHex||!/^[0-9a-f]{64}$/.test(keyHex))fail(503,'加密配置不可用')
    key??=crypto.subtle.importKey('raw',Uint8Array.from(keyHex.match(/../g),h=>parseInt(h,16)),
      'AES-GCM',false,['encrypt','decrypt'])
    return key
  }
  return {
    async seal(scope,value){
      const iv=crypto.getRandomValues(new Uint8Array(12))
      const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(scope)},
        await load(),enc.encode(JSON.stringify(value)))
      return {v:1,iv:b64(iv),data:b64(data)}
    },
    async open(scope,box){
      if(box?.v!==1)throw Error('Invalid version')
      const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes64(box.iv),additionalData:enc.encode(scope)},
        await load(),bytes64(box.data))
      return JSON.parse(new TextDecoder().decode(data))
    }
  }
}

export function api(db,auth,origin,keyHex,requestFeeds=fetch){
 const feeds=newsService(db,digest,requestFeeds)
 const keys=vault(keyHex)
 // Site review is additive. It never replaces per-topic ownership checks.
 async function isReviewer(s){
   if(s.uid===auth.superadmin)return true
   const role=await db.get('superadmin-'+s.uid,'superadmin')
   return role?.uid===s.uid&&role.state==='active'
 }
 const profile=async s=>({uid:s.uid,name:s.name,superadmin:await isReviewer(s)})
 async function signIn(b,register){
   const name=username(b.name)
   const pass=password(b.password)
   await db.limit('login-name',name,12)
   if(register)await auth.create(name,pass)
   const uid=await auth.login(name,pass)
   if(!uid)fail(401,'用户名或密码不正确')
   const token=newSession()
   const s={id:await digest(token),name,uid,expires:Date.now()+idleTime}
   await db.start(s)
   return {token,user:await profile(s)}
 }
 async function session(req,action){
   const token=req.headers.get('x-ru-session')||''
   if(!/^[0-9a-f]{64}$/.test(token))authError()
   const sid=await digest(token)
   const s=await db.get(sid,'session')
   if(!s||!s.uid||!(s.expires>Date.now()))authError()
   if(action!=='logout' && !await db.touch(sid,Date.now()+idleTime))authError()
   return s
 }
 async function startTracking(topic){
  // A failed news provider or settings write cannot roll back a published
  // topic. The next owner visit also ensures missing settings are created.
  try{await feeds.ensureTracking(topic)}catch{console.error('Unable to initialize topic news')}
 }
 async function protect(id,s){
   const {contact,help,...data}=s
   const box=await keys.seal('contact:'+id+':'+s.id,{...contact,help})
   return {...data,box}
 }
 async function reveal(id,row){
   const {box,...data}=row
   if(!box)throw Error('Unmigrated contact')
   const {help=data.help||'',...contact}=await keys.open('contact:'+id+':'+row.id,box)
   return {...data,help,contact}
 }

 return async req=>{
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Max-Age':'3600','Access-Control-Allow-Headers':'content-type, x-ru-session','X-Content-Type-Options':'nosniff'}
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers})
  if(req.method==='OPTIONS')return new Response(null,{headers})
  try{
    if(req.headers.get('origin')&&req.headers.get('origin')!==origin)denied()
    // A simple CORS request avoids an extra preflight for anonymous reads only.
    const type=req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    const simpleRead=type==='text/plain'
    if(req.method!=='POST'||type!=='application/json'&&!simpleRead)fail(405,'请使用站内表单')
    const reader=req.body?.getReader()
    check(reader)
    let raw=''
    const decoder=new TextDecoder()
    for(;;){
      const part=await reader.read()
      if(part.done)break
      raw+=decoder.decode(part.value,{stream:true})
      check(raw.length<(simpleRead?500:2900000),'文件过大')
    }
    raw+=decoder.decode()
    let b
    try{b=JSON.parse(raw)}catch{fail(400,'无效请求')}
    check(b&&typeof b==='object')
    const {action}=b
    let {id}=b
    if(simpleRead&&!['list','view','supporters'].includes(action))fail(405,'请使用站内表单')
    const maxRequest=action==='revise'?205000:action==='apply'?180000:action==='decide'?27500:16000
    check(typeof action==='string' && (['tip','uploadMedia','tipUpload'].includes(action)||raw.length<maxRequest))
    if(!Object.hasOwn(quotas,action))fail(404,'操作不存在')
    const ip=req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()||'unknown'
    await Promise.all([!publicActions.has(action)&&db.limit('admin',ip,60),db.limit(action,ip,quotas[action])])
    if(action==='list'){
      const rows=await db.publicTopics()
      // Rank before selecting the cover preview. Numbers are assigned at first publication.
      rows.sort((a,b)=>b.supporterCount-a.supporterCount||b.eventNo-a.eventNo)
      const cards=await withImages(db,rows)
      return reply({topics:cards.map((card,i)=>({...card,supporterCount:rows[i].supporterCount}))})
    }
    if(action==='newsTick'){
      const token=req.headers.get('x-ru-watch')
      if(!token||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))denied()
      const tracked=await db.get(id)
      if(tracked?.state!=='approved')denied()
      await feeds.sync(tracked,token)
      return reply({ok:true})
    }
    if(action==='register'||action==='login')return reply(await signIn(b,action==='register'))
    const account=publicActions.has(action)?null:await session(req,action)
    if(action==='logout'){
      await db.end(account.id)
      return reply({ok:true})
    }
    if(action==='me')return reply({user:await profile(account)})
    if(action==='password'){
      const pass=password(b.newPassword)
      if(await auth.login(account.name,password(b.password))!==account.uid)fail(400,'当前密码不正确')
      await auth.update(account.uid,pass)
      await db.endAll(account.uid)
      return reply({ok:true})
    }
    if(action==='uploadMedia')return reply(await uploadMedia(db,b,account.uid))
    if(action==='mine'){
      const rows=(await db.list('topic',null,null,account.uid)).filter(t=>t.owner===account.uid)
      const cards=await withImages(db,rows)
      return reply({topics:cards.map((card,i)=>({...card,state:rows[i].state}))})
    }
    if(action==='apply'){
      const fields=content(b)
      await verifyImages(db,fields,account.uid)
      const data={...fields,id:crypto.randomUUID(),created:now(),owner:account.uid,state:'pending',version:crypto.randomUUID()}
      await db.add('topic',data.id,data)
      return reply({id:data.id})
    }
    if(reviewActions.has(action)){
      if(!await isReviewer(account))denied()
      if(action==='previewNews')return reply(await feeds.preview(b.keyword))
      if(action==='queue'){
        const rows=await db.list('topic',null,'pending')
        const items=await withImages(db,rows,true)
        return reply({topics:items.map((item,i)=>({...item,version:rows[i].version||''}))})
      }
      check(['approved','rejected'].includes(b.state))
      check(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id))
      const row=await db.get(id)
      check(row?.state==='pending','申请已处理或不存在')
      check((row.version||'')===(b.version??''),'版本已变化，请刷新后重试')
      const next={...row,state:b.state}
      if(next.state==='approved')setCoverPreview(next,b)
      check(await db.replaceTopic(row,next),'申请已处理，请刷新')
      if(next.state==='approved')await startTracking(next)
      return reply({ok:true})
    }
    const byNumber=(action==='view'||action==='supporters')&&typeof id==='string'&&/^[1-9][0-9]{0,9}$/.test(id)
    check(byNumber||typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id),'专题编号不正确')
    const nick=action==='support'?text(b.nick,32):''
    if(action==='support')check(/[^\s\p{Cf}]/u.test(nick),'请填写昵称')
    const t=byNumber?await db.publicTopic(id):await db.get(id)
    if(byNumber&&t)id=t.id
    if(account&&(!t||t.owner!==account.uid))denied()
    if(action==='edit'){
      const [item]=await withImages(db,[t.draft?{...t,...t.draft}:t],true)
      return reply({topic:item,state:t.state,version:t.version||''})
    }
    if(action==='revise'){
      check((t.version||'')===b.version,'版本已变化，请重新打开编辑页')
      const fields=content(b)
      await verifyImages(db,fields,account.uid)
      // Only previously approved topics can be published by their owner.
      // Never trust a submitted state, owner or topic number.
      const live=t.state==='approved'
      const {draft,lastReview,blocks,...base}=t
      const next={...base,...fields,state:live?'approved':'pending',updated:now()}
      if(live)setCoverPreview(next,b)
      check(await db.replaceTopic(t,next),'专题已更新，请刷新后重试')
      if(live)await startTracking(next)
      return reply({id,state:next.state,eventNo:next.eventNo})
    }
    if(action==='manage'){
      if(t.state!=='approved')return reply({state:t.state})
      const [supporters,tips,board]=await Promise.all([db.list('support',id),db.list('tip',id),feeds.management(t)])
      return reply({state:t.state,topic:topic(t),
        supporters:await Promise.all(supporters.sort((a,b)=>(b.priority||0)-(a.priority||0)).map(s=>reveal(id,s))),tips:tips.map(t=>tipForDisplay(t,true)),...board})
    }
    if(!t||t.state!=='approved')fail(404,'专题不存在或尚未公开')
    if(action==='view'){
      const [[item],support,news,tips]=await Promise.all([withImages(db,[t],true),publicSupport(db,id),db.list('news',id),db.list('tip',id,'approved')])
      return reply({topic:item,...support,
        news:feeds.published(news),tips:tips.filter(published).map(t=>tipForDisplay(t))})
    }
    if(action==='supporters')return reply({topic:{id,title:t.title,eventNo:t.eventNo},...await publicSupport(db,id,true)})
    if(action==='tip')return reply(await saveTip(db,b,keyHex))
    if(action==='tipUpload'&&b.row===undefined)return reply(await stageAttachment(db,b))
    if(['ownTip','reviseTip','deleteTip','ownAttachment','tipUpload'].includes(action)){
      if(action!=='ownAttachment'&&action!=='tipUpload')await db.limit('tip-code',ip,16)
      const own=await authorTip(db,b,action==='ownTip')
      if(action==='ownTip')return reply({tip:tipForDisplay(own,true)})
      if(action==='ownAttachment')return reply(await readAttachment(db,b,false,own))
      if(action==='tipUpload')return reply(await stageAttachment(db,b,own))
      if(action==='deleteTip')return reply(await deleteTip(db,id,own))
      return reply(await reviseTip(db,b,own))
    }
    if(action==='publicAttachment')return reply(await readAttachment(db,b,true))
    if(action==='support'){
      // Older forms allowed an explicit private submission. Do not publish it silently.
      check(b.visible===undefined||b.visible===true,'支持资料将公开，请刷新页面后重新确认')
      const s={id:crypto.randomUUID(),nick,job:text(b.job,50),message:text(b.message,500),help:text(b.help,300),visible:true,created:now(),
        contact:{email:text(b.email,200),qq:text(b.qq,32),wechat:text(b.wechat,64),phone:text(b.phone,40)}}
      await db.add('support',id,await protect(id,s))
      return reply({ok:true,supporter:supporter(s)})
    }
    if(!account)denied()
    if(action==='pinSupport'){
      const priority=b.priority
      check(Number.isInteger(priority)&&priority>=0&&priority<=10,'优先级应为 1 至 10，取消置顶请选择 0')
      if(!await db.pinSupport(id,tipKey(b.row),priority))fail(404,'支持记录不存在或未公开')
      return reply({ok:true})
    }
    if(action==='moderateTip')return reply(await moderateTip(db,b))
    if(action==='download')return reply(await readAttachment(db,b,false))
    if(action==='setNewsWatch')return reply(await feeds.configure(id,b))
    if(action==='syncNews')return reply(await feeds.sync(t))
    if(action==='publishNews')return reply(await feeds.publish(id,tipKey(b.row)))
    if(action==='collect')return reply(await feeds.collect(id,b.keyword))
    if(action==='news'){
      const href=url(b.url)
      const news={url:href,title:text(b.title,180,true),day:date(b.day),publisher:text(b.publisher,60,true),summary:text(b.summary,600)}
      return reply(await feeds.manual(id,news))
    }
    if(action==='remove'){
      check(['news','support','tip'].includes(b.kind))
      const row=tipKey(b.row)
      if(b.kind==='news')return reply(await feeds.remove(id,row))
      if(b.kind==='tip'){
        const old=await db.tip(id,row)
        if(!old)fail(404,'投稿不存在')
        if((old.version||'')!==(b.version??''))tipConflict()
        return reply(await deleteTip(db,id,old))
      }else await db.remove(b.kind,id,row)
      return reply({ok:true})
    }
    return fail(404,'操作不存在')
  }catch(e){
    if(e.name==='TimeoutError')return reply({error:'新闻源暂时没有响应，请手动添加'},504)
    return reply({error:e.status?e.message:'服务暂不可用，请稍后再试'},e.status||500)
  }
 }
}
