import test from 'node:test'
import assert from 'node:assert/strict'
import {store,localAuth} from '../server.mjs'
import {api} from '../supabase/functions/topics/api.mjs'

const record={title:'测试',story:'事件',day:'2026-01-01'}
const password='本机测试密码OnlyForTest'
function fixture(t,feeds){
 const db=store(':memory:')
 t.after(()=>db.close())
 const auth=localAuth(db)
 const handler=api(db,auth,'http://localhost','23'.repeat(32),feeds)
 const client=token=>async(action,data={},status=200)=>{
  const headers={'Content-Type':'application/json'}
  if(token)headers['X-RU-Session']=token
  const r=await handler(new Request('http://localhost',{method:'POST',headers,body:JSON.stringify({...data,action})}))
  const value=await r.json()
  assert.equal(r.status,status,action+' '+(value.error||''))
  return value
 }
 const guest=client()
 async function register(name,root=false){
  const {token,user}=await guest('register',{name,password,superadmin:true})
  assert.equal(user.superadmin,false)
  if(root)auth.superadmin=user.uid
  return client(token)
 }
 return {db,auth,guest,register,client}
}

test('发起须登录，审核只限超级管理员，专题与私密数据按所有者隔离',async t=>{
 const {db,register,guest}=fixture(t)
 const root=await register('reviewer',true),a=await register('发起人甲'),b=await register('发起人乙')
 await guest('apply',record,401)
 await guest('queue',{code:'legacy'},401)
 await guest('rotateReview',{},404)
 await guest('rotateTopic',{},404)
 const {id}=await a('apply',{...record,owner:'forged',state:'approved'})
 const other=await b('apply',record)
 assert.deepEqual((await guest('list')).topics,[])
 assert.equal((await a('manage',{id})).state,'pending')
 assert.deepEqual((await b('mine')).topics.map(x=>x.id),[other.id])
 assert.equal((await a('mine')).topics[0].state,'pending')
 await guest('view',{id},404)
 await guest('support',{id,nick:'未通过'},404)
 await a('queue',{},403)
 await b('decide',{id,state:'approved'},403)
 await root('manage',{id},403)
 assert.equal((await root('queue')).topics.length,2)
 await root('decide',{id,state:'approved',version:(await root('queue')).topics.find(t=>t.id===id).version})
 await root('decide',{id:other.id,state:'rejected',version:(await root('queue')).topics.find(t=>t.id===other.id).version})
 await root('decide',{id,state:'approved'},400)
 assert.equal((await b('manage',{id:other.id})).state,'rejected')
 assert.equal((await a('mine')).topics[0].state,'approved')
 assert(!('owner' in (await guest('list')).topics[0]))
 for(const nick of [undefined,null,'','  ','　','\u200b','a'.repeat(33)])await guest('support',{id,nick},400)
 const contact={phone:'12345678',email:'test@example.org',wechat:'私密',qq:'654321'}
 await guest('support',{id,nick:'隐藏',visible:false},400)
 await guest('support',{id,nick:'仅昵称'})
 await guest('support',{id,nick:'  公开  ',job:'设计师',help:'制作海报',message:'支持',visible:true,...contact})
 const file=btoa('%PDF-1.3\n%%EOF')
 await guest('tip',{id,note:'私密投稿',file,ext:'pdf'})
 const data=await a('manage',{id})
 assert.deepEqual(data.supporters[0].contact,contact)
 assert.equal(data.supporters[0].help,'制作海报')
 const row=data.tips[0].id
 const raw=db.list('support',id)
 assert.notEqual(raw[0].box.iv,raw[1].box.iv)
 for(const v of [...Object.values(contact),'制作海报'])assert(!JSON.stringify(raw).includes(v))
 assert.equal((await a('download',{id,row})).content,file)
 for(const action of ['manage','news','download','remove','collect']){
   await guest(action,{id,code:'legacy'},401)
   await b(action,{id,row},403)
   await root(action,{id,row},403)
 }
 const news={id,title:'进展',publisher:'媒体',day:record.day,url:'https://example.org'}
 await a('news',{...news,url:'javascript:void(0)'},400)
 await a('news',news)
 await a('news',news,409)
 const view=await guest('view',{id})
 assert.equal(view.count,2)
 assert.equal(view.news.length,1)
 assert.deepEqual(view.supporters.map(({id,priority,...s})=>s),[{nick:'公开',job:'设计师',message:'支持'},{nick:'仅昵称',job:'',message:''}])
 for(const v of [...Object.values(contact),'隐藏','制作海报','help','owner','box','contact'])assert(!JSON.stringify(view).includes(v))
 await a('remove',{id,kind:'tip',row,version:data.tips[0].version})
 await a('download',{id,row},404)
})
test('用户名、登录、改密、注销与会话超时',async t=>{
 const {db,guest,register,client}=fixture(t)
 const a=await register('Tester')
 await guest('register',{name:'tester',password},409)
 await guest('register',{name:'test1',password:'123'},400)
 await guest('login',{name:'tester',password:'wrongPassword'},401)
 assert.equal((await a('me')).user.name,'tester')
 const second=await guest('login',{name:'tester',password})
 const old=db.list('session').find(s=>s.uid===second.user.uid)
 assert(!JSON.stringify(old).includes(second.token))
 await a('password',{password:'wrongPassword',newPassword:password},400)
 const newPassword='test-login-changed-2026'
 await a('password',{password,newPassword})
 await a('me',{},401)
 assert.equal(db.list('session').length,0)
 await guest('login',{name:'tester',password},401)
 const {token}=await guest('login',{name:'tester',password:newPassword})
 assert(token)
 const fresh=await register('temporary')
 await fresh('logout')
 await fresh('mine',{},401)
 const exp=client(token)
 const {uid}=(await exp('me')).user
 db.touch(db.list('session').find(s=>s.uid===uid).id,1)
 await exp('mine',{},401)
})
test('所有私有操作先限流再验证身份',async t=>{
 const {db,guest}=fixture(t)
 const seen=[]
 db.limit=(name)=>seen.push(name)
 for(const action of ['decide','moderateTip','news','remove','download','manage','queue','collect','previewNews','me','mine','password','logout','apply']){
  await guest(action,{},401)
  assert.deepEqual(seen.slice(-2),['admin',action])
 }
 db.limit=()=>{throw Object.assign(Error('limit'),{status:429})}
 await guest('login',{},429)
})
test('已发布专题可立即改稿，首次审核和图片隔离不受影响',async t=>{
 const {db,register,guest}=fixture(t)
 const root=await register('reviewer',true),a=await register('发起人甲'),b=await register('发起人乙')
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
 const file={ext:'png',file:png}
 await guest('uploadMedia',file,401)
 const {key}=await a('uploadMedia',file)
 const blocks=[{type:'text',ops:[{insert:'经过'},{insert:'\n',attributes:{header:2}},{insert:'正文',attributes:{bold:true}},{insert:'\n'}]},{type:'photos',images:[key],caption:'现场'}]
 const draft={...record,cover:key,coverCaption:'图源说明',blocks}
 await b('apply',draft,400)
 await a('apply',{...draft,blocks:[{type:'text',ops:[{insert:'链接',attributes:{link:'javascript:example'}}]}]},400)
 const {id}=await a('apply',draft)
 assert.equal((await guest('list')).topics.length,0)
 const [proposal]=(await root('queue')).topics
 assert(proposal.images[key].startsWith('data:image/png'))
 await a('revise',{...draft,id,version:proposal.version})
 await root('decide',{id,version:proposal.version,state:'approved'},400)
 await root('decide',{id,version:(await root('queue')).topics[0].version,state:'approved'})
 const published=(await guest('view',{id})).topic
 assert.equal(published.blocks[0].ops[2].attributes.bold,true)
 assert.equal(published.blocks[1].caption,'现场')
 assert.equal(published.coverCaption,'图源说明')
 assert.equal(published.story,'经过\n正文')
 assert(!('blocks' in (await guest('list')).topics[0]))
 await b('edit',{id},403)
 await b('revise',{id,...record},403)
 await guest('support',{id,nick:'支持者'})
 let version=(await a('edit',{id})).version
 const first=await a('revise',{...draft,id,title:'新稿',version})
 assert.equal(first.state,'approved')
 assert.equal(first.eventNo,1)
 assert.equal((await guest('view',{id})).topic.title,'新稿')
 assert.equal((await guest('list')).topics[0].title,'新稿')
 assert.deepEqual((await root('queue')).topics,[])
 await root('decide',{id,version,state:'approved'},400)
 await a('revise',{...draft,id,title:'不应覆盖',version},400)
 version=(await a('edit',{id})).version
 await a('revise',{...draft,id,title:'通过的新稿',version})
 assert(!db.get(id).draft)
 const view=await guest('view',{id})
 assert.equal(view.topic.title,'通过的新稿')
 assert.equal(view.count,1)
})

async function publishedFixture(t,feeds){
 const f=fixture(t,feeds)
 const root=await f.register('reviewer',true),owner=await f.register('发起人'),other=await f.register('其他人')
 async function add(client,title){
  const {id}=await client('apply',{...record,title})
  const version=(await root('queue')).topics.find(row=>row.id===id).version
  await root('decide',{id,state:'approved',version})
  return id
 }
 const id=await add(owner,'事件甲'),second=await add(other,'事件乙')
 return {...f,root,owner,other,id,second}
}

test('公开投稿须由本专题管理员审核，附件跟随正文权限，撤下后立即拒绝下载',async t=>{
 const {root,owner,other,id,second,guest,db}=await publishedFixture(t)
 const nonce='a'.repeat(64),assets=[]
 for(let i=0;i<10;i++){
  const file=btoa('%PDF-1.4\n'+i+'\n%%EOF')
  const a=await guest('tipUpload',{id,nonce,ext:'pdf',file})
  assets.push(a.key)
 }
 const body={id,note:'测试内容',audience:'public',nonce,assets}

 await guest('tip',{...body,nonce:'b'.repeat(64)},400)
 await guest('tip',{...body,id:second},400)
 assert.equal((await guest('tip',body)).state,'pending')
 assert((await guest('tip',body)).ok)
 const admin=await owner('manage',{id})
 assert.equal(admin.tips.length,1)
 const tip=admin.tips[0]
 assert.equal(tip.attachments.length,10)
 assert.equal(tip.state,'pending')
 assert.deepEqual((await guest('view',{id})).tips,[])
 const payload={id,row:tip.id,index:9,version:tip.version}
 await guest('publicAttachment',payload,404)
 await guest('moderateTip',{...payload,state:'approved'},401)
 for(const wrong of [root,other]){
  await wrong('moderateTip',{...payload,state:'approved'},403)
  await wrong('download',payload,403)
 }
 await other('moderateTip',{...payload,id:second,state:'approved'},404)
 assert.equal(atob((await owner('download',payload)).content),'%PDF-1.4\n9\n%%EOF')
 await owner('moderateTip',{...payload,state:'approved'})
 await owner('moderateTip',{...payload,state:'approved'},409)
 const open=await guest('view',{id})
 assert.equal(open.tips[0].attachments.length,10)
 for(const v of [...assets,'key','nonce','parent','topicId'])assert(!JSON.stringify(open.tips).includes(v))
 await guest('publicAttachment',{...payload,id:second},404)
 await guest('publicAttachment',{...payload,index:10},400)
 assert.equal((await guest('publicAttachment',payload)).ext,'pdf')
 await owner('moderateTip',{...payload,state:'withdrawn'})
 assert.deepEqual((await guest('view',{id})).tips,[])
 await guest('publicAttachment',payload,404)
 await owner('remove',{...payload,kind:'tip'})
 assert.equal(db.list('tipAsset').length,0)
 assert.equal(db.list('tipBlob').length,0)
})

test('私密及旧投稿永远不进入公开审核，公开留言不带可提供帮助和联系信息',async t=>{
 const {id,db,guest,owner}=await publishedFixture(t)
 await guest('support',{id,nick:'读者',message:'加油',help:'公司内部沟通',wechat:'测试微信'})
 await guest('support',{id,nick:'公开',message:'a'.repeat(501)},400)
 await guest('tip',{id,note:'私密',state:'approved'})
 await guest('tip',{id,note:'可公开',audience:'public'})
 db.add('tip',id,{id:crypto.randomUUID(),note:'历史私密'})
 const {tips,supporters}=await owner('manage',{id})
 assert.equal(supporters[0].help,'公司内部沟通')
 assert.equal(supporters[0].message,'加油')
 for(const t of tips){
  if(t.state==='private')await owner('moderateTip',{id,row:t.id,version:t.version,state:'approved'},403)
  else await owner('moderateTip',{id,row:t.id,version:t.version,state:'rejected'})
 }
 const result=await guest('view',{id})
 assert.deepEqual(result.tips,[])
 assert.deepEqual(result.supporters.map(({id,priority,...s})=>s),[{nick:'读者',job:'',message:'加油'}])
 await guest('tip',{id,note:'bad',audience:'approved'},400)
 await guest('tip',{id,note:'超限',assets:Array.from({length:11},(_,i)=>String(i).padStart(64,'0'))},400)
 await guest('tipUpload',{id,nonce:'9'.repeat(64),ext:'jpg',file:btoa('%PDF-1.4')},400)
})

test('跨域简单请求仅能读取公开列表和专题，拒绝写入、登录及管理请求',async t=>{
 const {db,id}=await publishedFixture(t)
 const handler=api(db,localAuth(db),'https://example.org','23'.repeat(32))
 const request=(action,origin='https://example.org')=>handler(new Request('https://example.org/api',{
  method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8',origin},
  body:JSON.stringify({action,id,nick:'example',note:'example'})
 }))
 for(const action of ['list','view']){
  assert.equal((await request(action)).status,200)
  assert.equal((await request(action,'https://other.example')).status,403)
 }
 for(const action of ['login','register','support','tip','tipUpload','manage','publicAttachment','ownTip','reviseTip','deleteTip','ownAttachment','decide']){
  assert.equal((await request(action)).status,405)
 }
 assert.equal(db.list('support').length,0)
})
test('旧版本单附件保持管理员可见，上传被中断可以安全重试',async t=>{
 const {id,owner,guest,db}=await publishedFixture(t)
 const file=btoa('%PDF-1.4\n%%EOF')
 const data={id,note:'旧版本',file,ext:'pdf'}
 await guest('tip',data)
 const [tip]=(await owner('manage',{id})).tips
 assert.equal(tip.state,'private')
 assert.equal(tip.attachments[0].ext,'pdf')
 assert.equal((await owner('download',{id,row:tip.id})).content,file)
 await guest('publicAttachment',{id,row:tip.id},404)
 const nonce=crypto.randomUUID().replaceAll('-','').repeat(2)
 const upload={id,file,ext:'pdf',nonce}
 const {key}=await guest('tipUpload',upload)
 assert.equal((await guest('tipUpload',upload)).key,key)
 assert.equal(db.list('tipAsset').length,1)
 assert.equal(db.list('tipBlob').length,1)
 await guest('tip',{id,note:'稿件',audience:'private',nonce,assets:[key]})
 await guest('tip',{id,note:'稿件',audience:'public',nonce,assets:[key]},409)
 assert.equal((await guest('view',{id})).tips.length,0)
})
test('首次发布由超管生成封面预览，后续由发起人更新，换图时清除旧预览',async t=>{
 const {register,guest}=fixture(t)
 const root=await register('审核员',true),owner=await register('发布人')
 const {key:cover}=await owner('uploadMedia',{ext:'jpg',file:'/9j/AAAA'})
 const preview='/9j/BBBB'
 const {id}=await owner('apply',{...record,cover,preview})
 const pending=(await root('queue')).topics[0]
 assert(!pending.preview)
 const decision={id,state:'approved',version:pending.version,cover}
 await root('decide',{...decision,preview,cover:null},400)
 await root('decide',{...decision,preview:'data:text/html'},400)
 await root('decide',{...decision,preview})
 assert.equal((await guest('list')).topics[0].preview,preview)
 assert.equal((await guest('view',{id})).topic.preview,preview)
 const edit=await owner('edit',{id})
 const {key}=await owner('uploadMedia',{ext:'jpg',file:'/9j/CCCC'})
 await owner('revise',{...record,id,version:edit.version,cover:key,preview:'invalid'},400)
 await owner('revise',{...record,id,version:edit.version,cover:key,preview:'/9j/DDDD'})
 assert.equal((await guest('view',{id})).topic.preview,'/9j/DDDD')
 await owner('revise',{...record,id,version:(await owner('edit',{id})).version,cover:null})
 assert.deepEqual((await root('queue')).topics,[])
 assert(!(await guest('view',{id})).topic.preview)
})

test('首页只返回专题，新闻按专题独立读取和移除',async t=>{
 const {id,second,guest,owner,other,db}=await publishedFixture(t)
 const report={day:'2026-12-21',publisher:'示例媒体',url:'https://example.org/report'}
 await owner('news',{...report,id,title:'甲的报道'})
 await other('news',{...report,id:second,title:'乙的报道'})
 const reads=[]
 const list=db.list.bind(db)
 db.list=(...args)=>{reads.push(args[0]);return list(...args)}
 const feed=db.publicTopics.bind(db)
 db.publicTopics=()=>{reads.push('feed');return feed()}
 const supporters=db.supporters.bind(db)
 db.supporters=(...args)=>{reads.push('supporters');return supporters(...args)}
 const home=await guest('list')
 assert.deepEqual(Object.keys(home),['topics'])
 assert.equal(home.topics.length,2)
 assert.deepEqual(reads,['feed'])
 const view=await guest('view',{id})
 assert.deepEqual(view.news.map(row=>row.title),['甲的报道'])
 const row=view.news[0].id
 await other('remove',{id,kind:'news',row},403)
 await owner('remove',{id,kind:'news',row})
 assert.deepEqual((await guest('view',{id})).news,[])
 assert.deepEqual((await guest('view',{id:second})).news.map(row=>row.title),['乙的报道'])
})

test('修改码随创建回执返回，投稿重试幂等，列表和管理员均拿不到凭据',async t=>{
 const {id,second,owner,guest,db}=await publishedFixture(t)
 const b={id,nonce:'b'.repeat(64),audience:'public',note:'校对内容'}
 const receipt=await guest('tip',b)
 assert.match(receipt.editCode,/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){6}$/)
 assert.deepEqual(await guest('tip',b),receipt)
 assert.equal(db.list('tip',id).length,1)
 const code=receipt.editCode
 const {tip}=await guest('ownTip',{id,code:code.replaceAll('-',' ').toLowerCase()})
 assert.equal(tip.note,b.note)
 assert.equal(tip.state,'pending')
 assert.equal(tip.editable,true)
 const auth={id,code,row:tip.id,version:tip.version}
 const [raw]=db.list('tip',id)
 assert(!JSON.stringify(raw).includes(code))
 assert(!JSON.stringify(raw).includes(b.nonce))
 assert.equal(raw.editHash.length,64)
 const alt=await guest('tip',{id,nonce:'c'.repeat(64),note:'另一份'})
 assert.notEqual(alt.editCode,code)
 const otherTopic=await guest('tip',{...b,id:second})
 assert.notEqual(otherTopic.editCode,code)
 for(const bad of [{...auth,id:second},{...auth,code:alt.editCode},{...auth,code:'A'.repeat(28)},{...auth,code:undefined}]){
  await guest('ownTip',bad,403)
  await guest('reviseTip',{...bad,note:'不该写入'},403)
  await guest('deleteTip',bad,403)
 }
 await owner('moderateTip',{id,row:tip.id,version:tip.version,state:'approved'})
 const view=await guest('view',{id})
 assert.equal(view.tips[0].editable,true)
 assert(!('version' in view.tips[0]))
 for(const r of [view,await owner('manage',{id}),await guest('list'),tip]){
  for(const key of [code,'editHash','editCode',raw.editHash,b.nonce])assert(!JSON.stringify(r).includes(key))
 }
})

test('公开稿修改即下架并重审，旧版本不能审核、覆盖或删除新稿',async t=>{
 const {id,owner,guest}=await publishedFixture(t)
 const {editCode:code}=await guest('tip',{id,note:'原文',audience:'public'})
 const get=async()=>(await guest('ownTip',{id,code})).tip
 const initial=await get()
 const author={id,row:initial.id,version:initial.version,code}
 const review={id,row:initial.id,state:'approved',version:initial.version}
 const edited=await guest('reviseTip',{...author,note:'第一次改稿',state:'approved'})
 assert.equal(edited.state,'pending')
 await owner('moderateTip',review,409)
 await owner('moderateTip',{id,row:initial.id,state:'approved'},409)
 await owner('remove',{id,kind:'tip',row:initial.id,version:initial.version},409)
 await guest('deleteTip',author,409)
 await guest('reviseTip',{...author,note:'过期改稿'},409)
 const current=await get()
 assert.notEqual(current.version,initial.version)
 await owner('moderateTip',{...review,version:current.version})
 assert.equal((await guest('view',{id})).tips[0].note,'第一次改稿')
 const noop=await guest('reviseTip',{...author,version:current.version,note:current.note})
 assert.deepEqual(noop,{ok:true,state:'approved',changed:false})
 const pending=await guest('reviseTip',{...author,version:current.version,note:'第二次改稿'})
 assert.equal(pending.state,'pending')
 assert.deepEqual((await guest('view',{id})).tips,[])
 const last=await get()
 await owner('moderateTip',{...review,version:last.version})
 assert.equal((await guest('view',{id})).tips[0].note,'第二次改稿')
 await guest('deleteTip',{...author,version:last.version})
 await guest('ownTip',{id,code},403)
 assert.deepEqual((await guest('view',{id})).tips,[])
 assert.deepEqual((await owner('manage',{id})).tips,[])
})

test('私密稿只能凭码修改，旧附件可保留和替换，正文和附件可一起删除',async t=>{
 const {id,owner,guest,db}=await publishedFixture(t)
 const nonce='4'.repeat(64),file=btoa('%PDF-1.4\ntest\n%%EOF')
 const a=await guest('tipUpload',{id,nonce,ext:'pdf',file})
 const {editCode:code}=await guest('tip',{id,nonce,note:'原文',assets:[a.key]})
 const {tip}=await guest('ownTip',{id,code})
 const auth={id,row:tip.id,version:tip.version,code}
 await guest('reviseTip',{...auth,note:'公开',audience:'public'},400)
 await guest('reviseTip',{...auth,note:'修改',keep:[1]},400)
 await guest('reviseTip',{...auth,note:'修改',keep:[0,0]},400)
 await guest('ownAttachment',{...auth,code:'B'.repeat(28)},403)
 assert.equal((await guest('ownAttachment',auth)).content,file)
 const batch='a'.repeat(64),newFile=btoa('%PDF-1.3\nnew\n%%EOF')
 const upload={...auth,nonce:batch,ext:'pdf',file:newFile}
 await guest('tipUpload',{...upload,code:'x'},403)
 const add=await guest('tipUpload',upload)
 await guest('reviseTip',{...auth,note:'中间稿',nonce:batch,assets:[a.key]},400)
 await guest('reviseTip',{...auth,note:'中间稿',nonce:'b'.repeat(64),assets:[add.key]},400)
 await guest('reviseTip',{...auth,note:'中间稿',nonce:batch,assets:[add.key]})
 const next=(await guest('ownTip',{id,code})).tip
 assert.equal(next.state,'private')
 assert.equal(next.attachments.length,2)
 assert.equal((await guest('ownAttachment',{...auth,version:next.version,index:1})).content,newFile)
 await guest('reviseTip',{...auth,version:next.version,note:'最终稿',keep:[1]})
 const last=(await owner('manage',{id})).tips[0]
 assert.equal(last.state,'private')
 assert.equal(last.attachments.length,1)
 assert.equal(last.note,'最终稿')
 assert.equal(db.list('tipAsset',id).length,1)
 await guest('publicAttachment',{id,row:tip.id},404)
 await guest('deleteTip',{...auth,version:last.version})
 assert.equal(db.list('tip',id).length,0)
 assert.equal(db.list('tipAsset',id).length,0)
 assert.equal(db.list('tipBlob').length,0)
})

test('专题支持者在 30 人处截断，完整列表与置顶顺序一致，只有本专题发起人能调整',async t=>{
 const {id,second,guest,owner,other,root,db}=await publishedFixture(t)
 const limit=db.limit
 db.limit=(key,...args)=>{if(key!=='support')return limit(key,...args)}
 const add=async n=>(await guest('support',{
  id,nick:'支持者'+n,job:n%2?'摄影师':'',message:'留言'+n,priority:10,
  help:'私密协助'+n,phone:'私密手机'+n
 })).supporter
 const subscribers=[]
 for(let n=1;n<=30;n++)subscribers.push(await add(n))
 let view=await guest('view',{id})
 assert.equal(view.count,30)
 assert.equal(view.supporters.length,30)
 assert.equal(view.supporters[0].nick,'支持者30')
 assert(view.supporters.every(r=>r.priority===0))
 subscribers.push(await add(31))
 const pin=(n,priority)=>({id,row:subscribers[n-1].id,priority})
 view=await guest('view',{id})
 assert.equal(view.count,31)
 assert.equal(view.supporters.length,30)
 assert.equal(view.supporters[29].nick,'支持者2')
 await guest('pinSupport',pin(1,8),401)
 await root('pinSupport',pin(1,8),403)
 await other('pinSupport',pin(1,8),403)
 await other('pinSupport',{...pin(1,8),id:second},404)
 for(const n of [-1,1.1,11,'10',null])await owner('pinSupport',pin(1,n),400)
 await owner('pinSupport',pin(1,10))
 await owner('pinSupport',pin(2,3))
 await owner('pinSupport',pin(12,3))
 const full=await guest('supporters',{id})
 view=await guest('view',{id})
 assert.equal(full.count,31)
 assert.equal(full.supporters.length,31)
 assert.deepEqual(view.supporters,full.supporters.slice(0,30))
 assert.deepEqual(full.supporters.slice(0,4).map(s=>s.nick),['支持者1','支持者12','支持者2','支持者31'])
 assert(!(JSON.stringify(full).match(/私密|help|phone|contact|box|owner/)))
 const manage=await owner('manage',{id})
 assert.equal(manage.supporters[0].help,'私密协助1')
 assert.equal(manage.supporters[0].contact.phone,'私密手机1')
 await owner('pinSupport',pin(1,0))
 view=await guest('view',{id})
 assert.equal(view.supporters[0].nick,'支持者12')
 assert(!view.supporters.find(s=>s.id===subscribers[0].id))
 assert.deepEqual((await guest('supporters',{id:second})).supporters,[])
})

test('仅附件可投稿，编辑时不可同时清空正文和附件',async t=>{
 const {id,guest,owner,db}=await publishedFixture(t)
 const msg='请输入投稿内容或上传附件'
 for(const note of [undefined,'  \n　','\u200b']){
  const r=await guest('tip',{id,assets:[],note},400)
  assert.equal(r.error,msg)
 }

 const nonce='c'.repeat(64),file=btoa('%PDF-1.4\n%%EOF')
 const {key}=await guest('tipUpload',{id,nonce,file,ext:'pdf'})
 const {editCode:code}=await guest('tip',{id,audience:'public',nonce,assets:[key]})
 const {tip}=await guest('ownTip',{id,code})
 assert.equal(tip.note,'')
 assert.equal(tip.attachments.length,1)
 const data={id,row:tip.id,version:tip.version}
 await owner('moderateTip',{...data,state:'approved'})
 const before=await guest('view',{id})
 assert.equal(before.tips[0].note,'')
 assert.equal((await guest('publicAttachment',data)).content,file)
 const bad=await guest('reviseTip',{...data,code,note:' ',keep:[]},400)
 assert.equal(bad.error,msg)
 assert.equal((await guest('publicAttachment',data)).content,file)
 await guest('reviseTip',{...data,code,note:'加正文'})
 const next=await guest('ownTip',{id,code})
 assert.equal(next.tip.state,'pending')
 await guest('reviseTip',{...data,version:next.tip.version,code,note:'',keep:[0]})
 const last=await guest('ownTip',{id,code})
 assert.equal(last.tip.note,'')
 assert.equal(last.tip.attachments.length,1)
})

test('专题编号只在首次通过时分配，改稿不变，支持者与新闻按同一编号读取',async t=>{
 const {guest,owner,id,second,root}=await publishedFixture(t)
 const first=(await guest('view',{id:'1'})).topic
 assert.equal(first.id,id)
 assert.equal(first.eventNo,1)
 assert.equal((await guest('view',{id:'2'})).topic.id,second)
 await guest('support',{id,nick:'支持者'})
 await owner('news',{id,title:'报道',publisher:'媒体',url:'https://example.org/sample',day:'2026-12-01'})
 assert.equal((await guest('supporters',{id:'1'})).count,1)
 assert.equal((await guest('view',{id:'1'})).news.length,1)
 const {id:pending}=await owner('apply',{...record,eventNo:1})
 await guest('view',{id:'3'},404)
 const {version}=await owner('edit',{id})
 await owner('revise',{...record,id,version,title:'新标题',eventNo:2})
 const queue=(await root('queue')).topics
 assert.deepEqual(queue.map(t=>t.id),[pending])
 await root('decide',{id:pending,state:'approved',version:queue[0].version})
 assert.equal((await guest('view',{id:'1'})).topic.title,'新标题')
 assert.equal((await guest('view',{id:'3'})).topic.id,pending)
 assert.deepEqual((await guest('list')).topics.map(t=>t.eventNo),[1,3,2])
})

test('公开专题按全部公开支持人数倒序，同分按首次公开编号倒序',async t=>{
 const {db,guest,owner,other,id,second}=await publishedFixture(t)
 const order=async()=>{
  const {topics}=await guest('list')
  assert(!/支持者甲|联系电话|私密|owner|box|contact|help/.test(JSON.stringify(topics)))
  return topics.map(r=>[r.eventNo,r.supporterCount])
 }
 db.add('support',id,{id:'private',visible:false,nick:'私密'})
 db.add('support',id,{id:'legacy',nick:'私密'})
 await owner('apply',{...record,title:'待审核'})
 assert.deepEqual(await order(),[[2,0],[1,0]])
 const {supporter}=await guest('support',{id,nick:'支持者甲',phone:'联系电话'})
 assert.deepEqual(await order(),[[1,1],[2,0]])
 const b=await guest('support',{id:second,nick:'乙'})
 await owner('pinSupport',{id,row:supporter.id,priority:10})
 assert.deepEqual(await order(),[[2,1],[1,1]])
 await other('remove',{id:second,kind:'support',row:b.supporter.id})
 assert.deepEqual(await order(),[[1,1],[2,0]])
 for(let i=0;i<30;i++){
  db.add('support',id,{id:'a'+i,visible:true,nick:'甲'})
  db.add('support',second,{id:'b'+i,visible:true,nick:'乙'})
 }
 assert.deepEqual(await order(),[[1,31],[2,30]])
 assert.equal((await guest('view',{id})).count,31)
 await owner('remove',{id,kind:'support',row:supporter.id})
 assert.deepEqual(await order(),[[2,30],[1,30]])
})

function rss(entries){
 return new Response('<rss version="2.0"><channel>'+entries.map(([title,url,date])=>
   '<item><title><![CDATA['+title+' - 站点甲]]></title><link>'+url+'</link><pubDate>'+(date||'Wed, 07 Jan 2026 12:30:00 GMT')+'</pubDate><source url="https://example.org/">站点甲</source></item>'
 ).join('')+'</channel></rss>')
}

test('新闻配置、手动获取、待公开与删除限定到专题所有者，公开列表无未审稿',async t=>{
 let rows=[
  ['事件甲 新进展与相关报道','https://example.org/a?utm_source=feed'],
  ['事件甲 新进展与相关报道','https://example.org/b'],
  ['事件乙 不匹配','https://example.org/c'],
  ['事件甲 过期报道','https://example.org/d','Thu, 20 Nov 2025 00:00:00 GMT'],
  ['事件甲 链接不合法','javascript:alert(1)']
 ]
 const fetchNews=async link=>link.includes('google.com')?rss(rows):new Response('<html>not an RSS feed</html>')
 const {id,second,guest,owner,other,db}=await publishedFixture(t,fetchNews)
 const settings={id,keyword:'事件甲',mode:'review'}
 assert.equal((await owner('manage',{id})).tracking.mode,'review')
 await owner('setNewsWatch',settings)
 const first=await owner('syncNews',{id})
 assert.equal(first.tracking.added,1)
 assert.deepEqual(first.tracking.sources,['Google 新闻'])
 assert.equal((await guest('view',{id})).news.length,0)
 const board=await owner('manage',{id})
 assert.equal(board.pendingNews.length,1)
 assert.equal(board.pendingNews[0].url,'https://example.org/a')
 const row=board.pendingNews[0].id
 const token=db.get('news-watch-'+id,'newsWatch').state
 assert(!JSON.stringify(board).includes(token))
 assert(!JSON.stringify((await guest('view',{id}))).includes('pendingNews'))
 await other('publishNews',{id:second,row},409)
 await owner('publishNews',{id,row})
 await owner('publishNews',{id,row},409)
 assert.equal((await guest('view',{id})).news[0].publisher,'站点甲')
 await owner('remove',{id,row,kind:'news'})
 assert.equal((await guest('view',{id})).news.length,0)
 rows.push(['事件甲 又一次回应','https://example.org/f'])
 await owner('syncNews',{id})
 const q=await owner('manage',{id})
 assert.equal(q.pendingNews.length,1)
 await owner('remove',{id,row:q.pendingNews[0].id,kind:'news'})
 await owner('setNewsWatch',{...settings,mode:'publish'})
 rows.push(['事件甲 公开回应','https://example.org/g'])
 const two=await owner('syncNews',{id})
 assert.equal(two.tracking.added,1)
 assert.deepEqual((await guest('view',{id})).news.map(n=>n.title),['事件甲 公开回应'])
 assert.equal((await owner('manage',{id})).pendingNews.length,0)
 await owner('setNewsWatch',{id,mode:'off'})
 await owner('syncNews',{id},400)
 assert.equal((await guest('view',{id:second})).news.length,0)
})

test('新闻检查拒绝重复调用与错误凭据，信源失败不等同零条更新',async t=>{
 const fake=async()=>new Response('not a feed')
 const {id,owner,db,auth}=await publishedFixture(t,fake)
 const handler=api(db,auth,'http://localhost','23'.repeat(32),fake)
 const tick=key=>handler(new Request('http://localhost',{method:'POST',headers:{'content-type':'application/json','x-ru-watch':key},body:JSON.stringify({id,action:'newsTick'})}))
 await owner('setNewsWatch',{id,keyword:'事件甲',mode:'review'})
 const key=db.get('news-watch-'+id,'newsWatch').state
 assert.equal((await tick('invalid')).status,403)
 const pair=await Promise.all([tick(key),tick(key)])
 assert.equal(pair.filter(r=>r.status===200).length,1)
 assert.equal((await tick(key)).status,403)
 const board=await owner('manage',{id})
 assert.equal(board.tracking.failed,true)
 assert.equal(board.tracking.added,0)
 assert.deepEqual(board.pendingNews,[])
})

test('新闻追踪设置与发布操作需专题管理员权限',async t=>{
 const {id,owner,guest,root,other}=await publishedFixture(t)
 const settings={id,keyword:'事件甲',mode:'review'}
 for(const action of ['setNewsWatch','syncNews','publishNews']){
  await guest(action,settings,401)
  await root(action,settings,403)
  await other(action,settings,403)
 }
 await owner('setNewsWatch',{...settings,mode:'bad'},400)
 await owner('setNewsWatch',{...settings,keyword:' '},400)
})

test('首次审核通过才默认启用新闻，旧专题按需初始化，保留手动改过的关键词与关闭选择',async t=>{
 const {register,db}=fixture(t)
 const root=await register('审核者',true),owner=await register('发起人')
 const {id}=await owner('apply',{...record,title:'华为22岁员工离世，家属称其生前遭孤立'})
 const watch=()=>db.get('news-watch-'+id,'newsWatch')
 assert(!watch())
 const draft=await owner('edit',{id})
 await owner('revise',{...record,id,title:draft.topic.title,version:draft.version,state:'approved'})
 assert.equal(db.get(id).state,'pending')
 assert(!watch())
 await root('decide',{id,state:'approved',version:db.get(id).version})
 assert.equal(watch().mode,'review')
 assert.equal(watch().keyword,'华为 22岁 员工')
 assert(watch().nextAt)
 const version=watch().state
 assert.equal((await owner('manage',{id})).tracking.mode,'review')
 assert.equal(watch().state,version)
 db.remove('newsWatch',id,'news-watch-'+id)
 assert.equal((await owner('manage',{id})).tracking.mode,'review')
 assert(watch())
 await owner('setNewsWatch',{id,mode:'publish',keyword:'自选 关键词'})
 await owner('revise',{...record,id,title:'替换标题',version:db.get(id).version})
 assert.equal(watch().keyword,'自选 关键词')
 assert.equal(watch().mode,'publish')
 await owner('setNewsWatch',{id,mode:'off'})
 await owner('revise',{...record,id,title:'再修改',version:db.get(id).version})
 assert.equal((await owner('manage',{id})).tracking.mode,'off')
})

test('用户提升为超级管理员仍能管理原专题，原超管不受影响，权限不跨专题',async t=>{
 const {register,db,guest}=fixture(t)
 const first=await register('超级管理员',true),owner=await register('jay'),other=await register('其他人')
 const {id}=await owner('apply',record)
 await first('decide',{id,version:db.get(id).version,state:'approved'})
 const {id:second}=await other('apply',record)
 const {uid}=(await owner('me')).user
 await owner('queue',{},403)
 db.add('superadmin',uid,{id:'superadmin-'+uid,uid,state:'active'})
 assert.equal((await owner('me')).user.superadmin,true)
 assert.equal((await first('me')).user.superadmin,true)
 assert.deepEqual((await owner('queue')).topics.map(r=>r.id),[second])
 await owner('decide',{id:second,state:'approved',version:db.get(second).version})
 await guest('tip',{id,note:'测试投稿',audience:'public'})
 const [entry]=(await owner('manage',{id})).tips
 await owner('moderateTip',{id,row:entry.id,version:entry.version,state:'approved'})
 assert.equal((await guest('view',{id})).tips.length,1)
 await owner('manage',{id:second},403)
 await first('manage',{id},403)
 db.remove('superadmin',uid,'superadmin-'+uid)
 await owner('queue',{},403)
 assert.equal((await owner('manage',{id})).state,'approved')
})

test('未通过的专题改稿仍需初审，超管和其他发起人不能代改他人专题',async t=>{
 const {register,db,guest}=fixture(t)
 const root=await register('超管甲',true),owner=await register('作者乙'),other=await register('作者丙')
 const {id}=await owner('apply',record)
 await root('decide',{id,version:db.get(id).version,state:'rejected'})
 const version=db.get(id).version
 const data={...record,id,version,state:'approved',eventNo:222,owner:'someone'}
 for(const c of [root,other])await c('revise',data,403)
 const revision=await owner('revise',data)
 assert.equal(revision.state,'pending')
 assert(!revision.eventNo)
 await guest('view',{id},404)
 assert.equal((await root('queue')).topics[0].id,id)
})
