import {DatabaseSync} from 'node:sqlite'
import {createServer} from 'node:http'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {api,digest} from './supabase/functions/topics/api.mjs'
import {randomBytes,randomUUID,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'

export function store(file){
 const sql=new DatabaseSync(file)
 sql.exec(`CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT,topic TEXT,state TEXT,data TEXT);
 CREATE INDEX IF NOT EXISTS topics ON records(kind,topic,state)`)
 // Match PostgreSQL's allocation on approval, including existing local topics.
 sql.exec(`CREATE TABLE IF NOT EXISTS topic_numbers(num INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT UNIQUE);
 INSERT INTO topic_numbers(topic) SELECT id FROM records r WHERE kind='topic' AND state='approved'
 AND NOT EXISTS(SELECT 1 FROM topic_numbers WHERE topic=r.id) ORDER BY rowid;
 UPDATE records SET data=json_set(data,'$.eventNo',(SELECT num FROM topic_numbers WHERE topic=records.id))
 WHERE kind='topic' AND state='approved' AND json_extract(data,'$.eventNo') IS NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS topic_number_unique ON records(json_extract(data,'$.eventNo')) WHERE kind='topic'`)
 for(const operation of ['INSERT','UPDATE']){
  sql.exec(`CREATE TRIGGER IF NOT EXISTS number_on_${operation}
   AFTER ${operation} ON records WHEN new.kind='topic' AND new.state='approved' AND json_extract(new.data,'$.eventNo') IS NULL
   BEGIN
    INSERT OR IGNORE INTO topic_numbers(topic) VALUES(new.id);
    UPDATE records SET data=json_set(data,'$.eventNo',(SELECT num FROM topic_numbers WHERE topic=new.id)) WHERE id=new.id;
   END`)
 }
 const buckets=new Map()
 const unpack=r=>r&&({...JSON.parse(r.data),...(r.state?{state:r.state}:{})})
 return {
 newsItem(id,row){
  return unpack(sql.prepare("SELECT data,state FROM records WHERE kind='news' AND topic=? AND id=?").get(id,row))
 },
 changeNews(id,kind,old,next){
  return sql.prepare("UPDATE records SET data=?,state=? WHERE kind=? AND topic=? AND id=? AND state IS ?")
   .run(JSON.stringify(next),next.state,kind,id,old.id,old.state||null).changes===1
 },
 publicTopics(){
  return sql.prepare(`SELECT t.data,coalesce(s.total,0) AS supporterCount FROM records t
   LEFT JOIN (SELECT topic,count(*) AS total FROM records
     WHERE kind='support' AND json_extract(data,'$.visible')=1 GROUP BY topic) s ON s.topic=t.id
   WHERE t.kind='topic' AND t.state='approved'`).all().map(r=>({...unpack(r),supporterCount:r.supporterCount}))
 },
 publicTopic(number){
  return unpack(sql.prepare("SELECT data,state FROM records WHERE kind='topic' AND state='approved' AND json_extract(data,'$.eventNo')=?").get(Number(number)))
 },
 supporters(id,limit){
  const where=" FROM records WHERE kind='support' AND topic=? AND json_extract(data,'$.visible')=1"
  const rows=sql.prepare('SELECT data'+where+" ORDER BY json_extract(data,'$.priority') DESC,rowid DESC LIMIT ?").all(id,limit??-1).map(unpack)
  const count=limit===null?rows.length:sql.prepare('SELECT count(*) AS n'+where).get(id).n
  return {rows,count}
 },
 pinSupport(id,row,priority){
  const expr=priority?"json_set(data,'$.priority',?)":"json_remove(data,'$.priority')"
  const args=priority?[priority,id,row]:[id,row]
  return sql.prepare("UPDATE records SET data="+expr+" WHERE kind='support' AND topic=? AND id=? AND json_extract(data,'$.visible')=1").run(...args).changes===1
 },
 putTip(key,ext,bytes){
  sql.prepare('INSERT OR IGNORE INTO records VALUES (?,?,?,NULL,?)').run('tip:'+key,'tipBlob',key,JSON.stringify({content:Buffer.from(bytes).toString('base64')}))
 },
 readTip(key){return this.get('tip:'+key,'tipBlob').content},
 tipAssets(id,keys){return keys.map(key=>this.get(key,'tipAsset')).filter(a=>a&&a.topicId===id)},
 tip(id,row){return unpack(sql.prepare("SELECT * FROM records WHERE kind='tip' AND topic=? AND id=?").get(id,row))},
 tipByCode(id,hash){
  const rows=sql.prepare("SELECT data,state FROM records WHERE kind='tip' AND topic=? AND json_extract(data,'$.editHash')=? LIMIT 2").all(id,hash)
  if(rows.length===1)return unpack(rows[0])
 },
 replaceTip(id,old,next){
  const where=" WHERE kind='tip' AND topic=? AND id=? AND state IS ? AND json_extract(data,'$.version') IS ?"
  const args=[id,old.id,old.state||null,old.version||null]
  if(!next)return sql.prepare('DELETE FROM records'+where).run(...args).changes===1
  return sql.prepare('UPDATE records SET state=?,data=?'+where).run(next.state,JSON.stringify(next),...args).changes===1
 },
 dropAssets(id,items){
  for(const a of items){
   this.remove('tipBlob',a.key,'tip:'+a.key)
   this.remove('tipAsset',id,a.key)
  }
 },
 limit(action,ip,quota){
  const slot=Math.floor(Date.now()/60000)
  const prev=buckets.get(action)
  const hits=prev?.slot===slot?prev.hits+1:1
  buckets.set(action,{slot,hits})
  if(hits>quota)throw Object.assign(Error('操作过于频繁，请稍后再试'),{status:429})
 },
 start(s){
  sql.prepare("DELETE FROM records WHERE kind='session' AND state<=?").run(String(Date.now()))
  this.add('session',s.uid,{...s,state:String(s.expires)})
 },
 touch(sid,expires){return sql.prepare("UPDATE records SET state=? WHERE kind='session' AND id=? AND state>?").run(String(expires),sid,String(Date.now())).changes},
 end(sid){sql.prepare("DELETE FROM records WHERE kind='session' AND id=?").run(sid)},
 endAll(uid){sql.prepare("DELETE FROM records WHERE kind='session' AND topic=?").run(uid)},
 updatePassword(id,data){sql.prepare("UPDATE records SET data=? WHERE id=? AND kind='account'").run(JSON.stringify(data),id)},
 add(kind,topic,data){
  try{sql.prepare('INSERT INTO records VALUES (?,?,?,?,?)').run(data.id,kind,topic,data.state||null,JSON.stringify(data))}
  catch(e){if(e.errcode===1555)throw Object.assign(Error('该链接已收录'),{status:409});throw e}
 },
 list(kind,topic=null,state=null){return sql.prepare('SELECT data,state FROM records WHERE kind=? AND (? IS NULL OR topic=?) AND (? IS NULL OR state=?) ORDER BY rowid DESC').all(kind,topic,topic,state,state).map(unpack)},
 file(id,row){return unpack(sql.prepare("SELECT * FROM records WHERE kind='file' AND topic=? AND id=?").get(id,row))},
 get(id,kind="topic"){
  const r=unpack(sql.prepare("SELECT * FROM records WHERE id=? AND kind=?").get(id,kind))
  if(r&&kind==='session')r.expires=Number(r.state)
  return r
 },
 upload(id,ext,bytes){sql.prepare('INSERT OR IGNORE INTO records VALUES (?,?,?,NULL,?)').run('img:'+id,'blob',id,JSON.stringify({url:'data:image/'+(ext==='jpg'?'jpeg':'png')+';base64,'+Buffer.from(bytes).toString('base64')}))},
 sign(paths){return Object.fromEntries(paths.map(key=>[key,this.get('img:'+key,'blob').url]))},
 replaceTopic(old,next){
  return sql.prepare("UPDATE records SET data=?,state=? WHERE id=? AND kind='topic' AND state=? AND json_extract(data,'$.version') IS ?").run(JSON.stringify({...next,version:randomUUID()}),next.state,old.id,old.state,old.version||null).changes
 },
 remove(kind,id,row){sql.prepare('DELETE FROM records WHERE kind=? AND topic=? AND id=?').run(kind,id,row)},
 close(){sql.close()}
 }
}

// Separate local preview accounts, never connected to production.
export function localAuth(db,superadmin){
 const derive=promisify(scrypt)
 async function record(id,pass){
  const salt=randomBytes(16).toString('hex')
  return {id,salt,hash:(await derive(pass,salt,64)).toString('hex')}
 }
 return {superadmin,
  async create(name,pass){
   const key=await digest('local:'+name)
   if(db.get(key,'account'))throw Object.assign(Error('用户名已被使用'),{status:409})
   db.add('account',name,{...await record(key,pass),uid:randomUUID()})
  },
  async login(name,pass){
   const r=db.get(await digest('local:'+name),'account')
   const candidate=await derive(pass,r?.salt||'none',64)
   return r&&timingSafeEqual(candidate,Buffer.from(r.hash,'hex'))?r.uid:null
  },
  async update(uid,pass){
   const r=db.list('account').find(a=>a.uid===uid)
   db.updatePassword(r.id,{...await record(r.id,pass),uid})
  }
 }
}

export async function run(){
 process.umask(0o077)
 const root=new URL('../rightsunion-check/private/',import.meta.url)
 await mkdir(root,{recursive:true,mode:0o700})
 const db=store(new URL('local.sqlite',root))
 const origin='http://127.0.0.1:8741'
 const keyPath=new URL('local-contact.key',root)
 try{await writeFile(keyPath,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'})}
 catch(e){if(e.code!=='EEXIST')throw e}
 const handler=api(db,localAuth(db,process.env.SUPERADMIN_ID),origin,(await readFile(keyPath,'utf8')).trim())
 const files={'/tip-images.js':'text/javascript','/news.js':'text/javascript','/supporters.js':'text/javascript','/tip-editor.js':'text/javascript','/vendor/serif/ru-journal.woff2':'font/woff2','/intake.js':'text/javascript','/client.js':'text/javascript','/logo.svg':'image/svg+xml','/vendor/quill/quill.js':'text/javascript','/vendor/quill/quill.snow.css':'text/css','/article.js':'text/javascript','/article.css':'text/css','/':'text/html','/style.css':'text/css','/app.js':'text/javascript','/config.js':'text/javascript','/art.js':'text/javascript'}
 for(const name of ['heading','reader','extended0','extended1','extended2','extended3','extended4'])files['/vendor/serif/'+name+'.woff']='font/woff'
 files['/vendor/serif/coverage.bin']='application/octet-stream'
 files['/export.js']='text/javascript'
 files['/vendor/pdfmake/pdfmake.min.js']='text/javascript'
 createServer(async(req,res)=>{
  try{
   if(req.headers.host!=='127.0.0.1:8741'){res.writeHead(403);res.end();return}
   if(req.url==='/api'){
    const parts=[];let size=0
    for await(const part of req){if((size+=part.length)>2920000){res.writeHead(413);res.end();return}parts.push(part)}
    const out=await handler(new Request(origin+'/api',{method:req.method,headers:req.headers,body:parts.length?Buffer.concat(parts):undefined}))
    res.writeHead(out.status,Object.fromEntries(out.headers));res.end(await out.text());return
   }
   req.url=req.url.split('?')[0]
   if(!Object.hasOwn(files,req.url)){res.writeHead(404);res.end();return}
   const data=await readFile(new URL('./docs'+(req.url==='/'?'/index.html':req.url),import.meta.url))
   res.writeHead(200,{'Content-Type':files[req.url]+'; charset=utf-8','Cache-Control':'no-store'});res.end(data)
  }catch{res.writeHead(500);res.end()}
 }).listen(8741,'127.0.0.1')
}
