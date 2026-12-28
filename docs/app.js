const el=id=>document.getElementById(id)
const escape = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const main=el('main')
const feedPlaceholder=main.querySelector('.feedPlaceholder').outerHTML
const links={home:'专题',saved:'收藏',supporters:'支持者',new:'发起专题',login:'专题管理员登录',manage:'我的专题',about:'关于',review:'专题审核',edit:'编辑专题',password:'修改密码'}
let route='',id='',eventNo='',topics=[],revision=0,currentView=null,currentManager=null,adminPane='tips',filter='all'
let saved=new Set()
try{saved=new Set(JSON.parse(localStorage.getItem('ru-topics')||'[]'))}catch{}
const narrowHeader=matchMedia('(max-width:920px)')
let drawerOpen=false
function drawer(on){
 drawerOpen=on
 document.body.classList.toggle('open',on)
 el('menu').setAttribute('aria-expanded',String(on))
 if(!el('menu').firstChild||el('menu').getAttribute('data-open')!==String(on)){
  el('menu').dataset.open=on
  el('menu').innerHTML=icon(on?'close':'menu')
 }
 el('menu').setAttribute('aria-label',on?'收起菜单':'展开菜单')
}
function searchPanel(on){
 el('searchBox').hidden=!on
 el('glass').setAttribute('aria-expanded',String(on))
 if(on){drawer(false);el('query').focus()}
 else{
  el('query').value=''
  if(route==='home'&&main.querySelector('#feed'))listing()
 }
}
drawer(false)
el('menu').onclick=()=>{if(!drawerOpen)searchPanel(false);drawer(!drawerOpen)}
el('nav').onclick=()=>drawer(false)
el('glass').innerHTML=icon('search')
el('glass').onclick=()=>searchPanel(el('searchBox').hidden)
el('searchClose').onclick=()=>searchPanel(false)
el('post').insertAdjacentHTML('afterbegin',icon('pen'))
const idleMs=15*60*1000
const sessionKey='ru-session'
let session=null,idleTimer,lastCheck=0,authMode='login',notice='',returnPage=''
const reader=makeReader(api,(()=>{try{return sessionStorage}catch{return null}})())
function navigation(){
 const item=slug=>`<a href="#${slug}" ${route===slug||slug==='home'&&['topic','supporters'].includes(route)?'aria-current="page"':''}>${links[slug]}</a>`
 const authPage=!session&&['new','login'].includes(route)
 const composing=session&&['new','edit'].includes(route)
 document.body.classList.toggle('composing',!!composing)
 document.body.dataset.page=route
 el('glass').hidden=!!composing
 el('post').hidden=authPage||!!composing
 const accountLinks=session?`
  <a href="#manage">我的专题</a>
  ${session.user.superadmin?'<a href="#review">专题审核</a>':''}
  <a href="#password">修改密码</a><button type="button" id="logout">退出登录</button>`
  :authPage?'':'<a href="#login">专题管理员登录</a>'
 const name=session?'<b>'+escape(session.user.name)+'</b>':''
 const regular=['home','saved','about'].map(item).join('')
 const account=el('account')
 if(narrowHeader.matches){
  const create=route==='new'?'':'<a class="mobileNew" href="#new">发起专题</a>'
  el('nav').innerHTML=regular+create+accountLinks
  account.innerHTML=session?`<button type="button" id="profile" aria-label="账号菜单" aria-controls="nav">${name}</button>`:''
  if(session)el('profile').onclick=()=>el('menu').click()
 }else{
  el('nav').innerHTML=regular
  account.innerHTML=accountLinks?`<details class="accountDrop" id="${session?'profile':'guestMenu'}">
   <summary aria-label="${session?'账号菜单':'展开菜单'}">${name}${icon(session?'down':'menu')}</summary>
   <div class="profileMenu">${session?'<small>'+(session.user.superadmin?'超级管理员':'专题管理员')+'</small>':''}
    ${accountLinks}
   </div></details>`:''
 }
}
narrowHeader.addEventListener('change',()=>{drawer(false);navigation()})
function remember(){
 try{if(session)sessionStorage.setItem(sessionKey,JSON.stringify(session));else sessionStorage.removeItem(sessionKey)}catch{}
}
function armIdle(){
 clearTimeout(idleTimer)
 if(session)idleTimer=setTimeout(expired,Math.max(1,session.until-Date.now()+10))
}
function signOut(message='',revoke=true){
 const prior=session
 reader.clearPrivate()
 recentImages.clear()
 session=null
 remember()
 clearTimeout(idleTimer)
 notice=message;returnPage=''
 if(prior&&revoke)request('logout',{},prior.token).catch(()=>{})
 if(['edit','manage','review','password'].includes(route))history.replaceState(null,'','#login')
 render()
}
function expired(){
 if(!session||Date.now()<session.until)return false
 signOut('登录已过期')
 return true
}
function activity(){
 if(!session||expired()||document.hidden)return
 if(Date.now()-lastCheck>240000){
  lastCheck=Date.now()
  api('me').catch(()=>{})
 }
}
for(const type of ['pointerdown','keydown','wheel','touchstart','input']){
 document.addEventListener(type,activity,{capture:true,passive:true})
}
document.addEventListener('visibilitychange',expired)
window.addEventListener('focus',expired)
window.addEventListener('pagehide',()=>{
 ++revision
 tipPhotos.reset()
 reader.clearPrivate()
 currentManager=null;currentView=null
 main.replaceChildren()
 el('account').replaceChildren();el('nav').replaceChildren()
})
async function request(action,data,token){
 const headers={'Content-Type':['list','view','supporters'].includes(action)?'text/plain;charset=UTF-8':'application/json'}
 if(token)headers['X-RU-Session']=token
 const readOnly=['list','view','supporters','mine','edit','manage','queue'].includes(action)
 const timeout=['uploadMedia','tipUpload'].includes(action)?60000:readOnly?14000:25000
 for(let attempt=0;;attempt++){
  try{
   const boot=window.publicStart
   let r
   if(boot&&boot.action===action&&boot.id===data.id&&boot.url===window.topicsAPI){
    delete window.publicStart
    r=await boot.response
   }
   r??=await fetch(window.topicsAPI,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',headers,body:JSON.stringify({...data,action}),signal:AbortSignal.timeout(timeout)})
   if(!r.ok&&r.status>=500)throw Object.assign(Error('服务暂时不可用，请稍后重试'),{status:r.status})
   const json=await r.json()
   if(!r.ok)throw Object.assign(Error(json.error||'请求失败，请重试'),{status:r.status})
   return json
  }catch(error){
   const transient=['TimeoutError','TypeError'].includes(error.name)||[502,503,504].includes(error.status)
   if(!(readOnly||action==='tipUpload'||action==='tip'&&data.nonce)||attempt||!transient||token&&session?.token!==token)throw error
   await new Promise(resolve=>setTimeout(resolve,450))
  }
 }
}
async function api(action,data={}){
 const privateAction=!['list','view','supporters','support','tip','tipUpload','publicAttachment','ownTip','reviseTip','deleteTip','ownAttachment','register','login'].includes(action)
 if(privateAction&&(!session||expired()))throw Error('请登录')
 const current=privateAction?session:null
 try{
  const result=await request(action,data,current?.token)
  if(current&&current===session){
   if(result.user){
    const changed=current.user.superadmin!==result.user.superadmin
    current.user=result.user
    if(changed){reader.invalidate('queue');navigation()}
   }
   lastCheck=Date.now()
   current.until=lastCheck+idleMs
   remember()
   armIdle()
  }
  return result
 }catch(e){
  if(current&&current===session&&e.status===401)signOut('登录已过期',false)
  throw e
 }
}
function loginFields(change=false){
 const signup=authMode==='register'
 const passwordInput=(name,label,auto)=>`<label>${label}<input name="${name}" type="password" required minlength="10" maxlength="72" autocomplete="${auto}"></label>`
 return (change?'':`<label>用户名<input name="name" required minlength="3" maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="3–32 个汉字、字母、数字、下划线或短横线"></label>`)+
 (change?passwordInput('password','当前密码','current-password'):'')+
 passwordInput(change?'newPassword':'password',change?'新密码':'密码',change||signup?'new-password':'current-password')+
 (change||signup?passwordInput('confirm','确认密码','new-password')+'<p>密码至少 10 个字符。请妥善保存，暂不支持自助找回。</p>':'')
}
function loginPage(){
 const signup=authMode==='register'
 main.innerHTML=`<div class="authBox"><div class="accountTabs">
 <button data-mode="login" aria-pressed="${!signup}">登录</button><span>/</span>
 <button data-mode="register" aria-pressed="${signup}">注册</button></div>
 ${form('auth',loginFields(),signup?'注册并继续':'登录')}</div>`
 el('auth').querySelector('output').textContent=notice
 notice=''
}
async function start(){
 let prior
 try{prior=JSON.parse(sessionStorage.getItem(sessionKey))}catch{}
 const path=location.hash.slice(1).split('/')[0]
 const canRead=/^[1-9]\d{0,9}$/.test(path)||['','home','saved','about','privacy'].includes(path)
 if(!prior?.token||prior.until<=Date.now()){
  remember();render();return
 }
 // Public content can paint while the session is being verified.
 if(canRead)render()
 else main.innerHTML=skeleton('mine')
 try{
  const data=await request('me',{},prior.token)
  if(session)return
  lastCheck=Date.now()
  session={token:prior.token,user:data.user,until:lastCheck+idleMs}
  armIdle()
 }catch{}
 remember()
 if(canRead&&['home','saved','topic','supporters','about'].includes(route)){
  navigation()
  if(currentView&&session)ownerControl(currentView.topic)
 }else render()
}
function feedback(error){return escape(error.name==='TypeError'||error.name==='TimeoutError'?'网络连接失败，请重试。':error.message)}
const button=(txt,attr='')=>`<button class="primary" ${attr}>${txt}</button>`
const field=(name,label,max,required=false,type='text',value='')=>`<label>${label}${required?' <em>*</em>':''}<input name="${name}" type="${type}" maxlength="${max}" ${required?'required':''} value="${escape(value)}" autocomplete="off"></label>`
const area=(name,label,max,required=false)=>`<label>${label}${required?' <em>*</em>':''}<textarea name="${name}" rows="4" maxlength="${max}" ${required?'required':''}></textarea></label>`
const form=(name,body,submit)=>`<form class="panel editor" id="${name}" autocomplete="off">${body}${submit?button(submit,'type="submit"'):''}<output role="status"></output></form>`
const back='<a class="back" href="#home">'+icon('back')+'所有专题</a>'
const ext=(url,label)=>`<a class="outside" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${headline(label)} ${icon('external')}</a>`
const shortDay=day=>escape(day.replaceAll('-','.'))
const eventDate=t=>`<time datetime="${escape(t.day)}">${shortDay(t.day)}</time>`
const heading=t=>`<h1>${headline(t.title)}</h1>`
const story=t=>`${coverView(t)}<div class="storyCopy">${eventDate(t)}<h2>${headline(t.title)}</h2><p>${escape(t.story.slice(0,200))}</p></div>`
function empty(title,action=''){return `<section class="empty"><h2>${title}</h2>${action}</section>`}
function mine(rows){
 const states={approved:'已通过',pending:'审核中',rejected:'已驳回'}
 main.innerHTML=pageTitle('我的专题')+(rows.length?rows.map(t=>`<a class="storyRow topicCard" href="#manage/${t.id}">${story(t)}<span class="badge ${t.state}">${states[t.state]}</span></a>`).join(''):empty('还没有发起专题','<a class="primary" href="#new">发起专题</a>'))
}
const pageTitle=(title,extra='')=>`<div class="pageTitle"><h1>${title}</h1>${extra}</div>`
const saveLink=key=>`<button type="button" data-save="${escape(key)}" title="${saved.has(key)?'取消收藏':'收藏'}" aria-pressed="${saved.has(key)}" aria-label="${saved.has(key)?'取消收藏':'收藏'}">${icon('saved')}</button>`
const intro=t=>escape(t.story.split('\n').find(s=>s.trim())?.slice(0,210)||'')
const topicLink=t=>'#'+t.eventNo
function topicRow(t,position){
 const cover=coverView(t,position===0)
 const count=Number.isSafeInteger(t.supporterCount)?`<span>${t.supporterCount} 人支持</span>`:''
 return `<li class="feedItem${cover?' withCover':''}">
  <a href="${topicLink(t)}" class="topicCard" aria-label="${escape(t.title)}">
   <span class="feedMeta">${eventDate(t)}${count}</span>
   <h2>${headline(t.title)}</h2>
   ${cover?`<span class="feedCover">${cover}</span>`:''}
   <p>${intro(t)}</p>
   <span class="readLink">阅读专题 ${icon('arrow')}</span>
  </a>
  ${saveLink(t.id)}
 </li>`
}
function listing(){
 const q=el('query').value.toLowerCase().trim()
 const rows=topics.filter(t=>(route!=='saved'||saved.has(t.id))&&[t.day,t.title,t.story,t.request].join(' ').toLowerCase().includes(q))
 const index=route==='home'&&!q
 const label=route==='saved'?'我的收藏':q?'搜索结果':'事件专题'
 const content=rows.length
  ?`<ul class="topicList" aria-labelledby="feedTitle">${rows.map(topicRow).join('')}</ul>`
  :q?empty('没有匹配的专题'):route==='saved'?empty('还没有收藏','<a href="#home">浏览专题</a>'):empty('暂无公开专题','<a class="primary" href="#new">发起专题</a>')
 main.innerHTML=`<div id="feed"><h1 id="feedTitle">${label}</h1>${content}</div>`
 if(index&&rows[0]&&!navigator.connection?.saveData){
  const first=String(rows[0].eventNo)
  const prefetch=()=>{
   if(route==='home'&&!el('query').value&&!reader.peek('view',{id:first}))reader.read('view',{id:first}).catch(()=>{})
  }
  if(window.requestIdleCallback)requestIdleCallback(prefetch,{timeout:800})
  else setTimeout(prefetch,160)
 }
}
function receipt(){
 main.innerHTML='<section class="empty"><h1>已提交审核</h1><a href="#manage">查看我的专题 →</a></section>'
}
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
function news(n){return `<div class="entry"><small class="byline">${eventDate(n)}<span>${escape(n.publisher)}</span></small><h3>${ext(n.url,n.title)}</h3>${n.summary?'<p>'+escape(n.summary)+'</p>':''}</div>`}
function aboutPage(){
 main.innerHTML=pageTitle('关于维权联盟',fileArt)+`<div class="about">
 <h2>专题与报道</h2><p>维权联盟收录公众提交的权益事件。专题发起人负责更新正文，审核投稿。新闻附有来源，收录不代表本站核实了报道中的每项说法。</p>
 <h2>留言与投稿</h2><p>昵称、职业和留言会直接公开。可提供的帮助和联系方式加密保存，仅专题管理员可见。</p>
 <p>匿名投稿默认在专题管理员审核通过后公开正文和附件。选择“仅专题管理员可见”时，投稿不会公开。</p></div>`
}
const topicControls=()=>`<div class="cta">${button('表达支持','type="button" data-invite="support"')}<button type="button" class="plain" data-invite="tip">匿名投稿</button></div>`
function showTopic(data){
 const {topic:t}=data
 currentView=data
 document.title=t.title+' · 维权联盟'
 main.innerHTML=`<div class="report"><div class="headline">${heading(t)}
 <div class="topicMeta">${eventDate(t)}<button id="bookmark" data-save="${t.id}" aria-pressed="${saved.has(t.id)}">${icon('saved')}<span>${saved.has(t.id)?'已收藏':'收藏'}</span></button>
 <button id="share" type="button">${icon('link')}分享</button>
 <a id="ownerLink" hidden href="#manage/${t.id}">管理专题 →</a>
 <button id="exportPdf" type="button" hidden>${icon('download')}导出 PDF</button></div>
 <p class="exportStatus" id="exportStatus" role="status"></p></div>
 <div class="reading">
 <aside class="rail"><div class="anchorList" aria-label="专题目录">
 ${[['body','正文'],['news','新闻追踪'],['publicTips','匿名投稿'],['supporters','支持者']].map(([k,label])=>`<button data-jump="${k}">${label}</button>`).join('')}
 </div>${topicControls()}</aside>
 <div class="reportMain">
 <section class="detail" id="body">${coverView(t,true)}${coverCredit(t)}${articleView(t)}</section>
 <section class="reportSection" id="news"><h2>新闻追踪</h2><div id="newsList"></div></section>
 <section class="reportSection" id="publicTips"><div class="sectionTitle"><h2>匿名投稿</h2><button data-invite="tip">我要投稿 ${icon('arrow')}</button></div><div id="openTips"></div></section>
 <section class="reportSection" id="supporters"><div class="sectionTitle"><h2>支持者<span id="total"></span></h2>
 <a id="allSupporters" hidden href="${topicLink(t)}/supporters">查看所有支持者 ${icon('arrow')}</a>
 <button id="inviteSupport" data-invite="support">表达支持 ${icon('arrow')}</button></div><div id="comments"></div></section>
 </div></div></div>${intakeForms()}`
 updateParticipation(data)
 wireIntake()
 ownerControl(t)
 el('exportPdf').onclick=exportTopic
 el('share').onclick=async ev=>{
  const b=ev.currentTarget
  try{
   const link=new URL('./',location.href);link.hash=topicLink(t)
   await navigator.clipboard.writeText(link.href)
   b.innerHTML=icon('check')+'已复制'
   setTimeout(()=>{b.innerHTML=icon('link')+'分享'},2000)
  }catch{window.prompt('复制专题链接',new URL(topicLink(t),new URL('./',location.href)).href)}
 }
 paintSection()
}
function updateParticipation(data){
 currentView=data
 el('newsList').innerHTML=data.news.slice().sort((a,b)=>b.day.localeCompare(a.day)).map(news).join('')||'<p class="hint">暂无报道</p>'
 el('openTips').innerHTML=(data.tips||[]).map(t=>tipRow(t,true)).join('')||'<p class="hint">暂无匿名投稿</p>'
 bindTipGallery(el('openTips'),data.tips||[],true)
 renderSupporters(data)
}
let pinnedSection=''
function jumpSection(key,instant=false){
 const target=el(key)
 if(!target)return
 pinnedSection=key
 target.scrollIntoView({behavior:instant||matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})
 paintSection()
}
function releaseSection(){pinnedSection=''}
for(const event of ['wheel','touchmove'])window.addEventListener(event,releaseSection,{passive:true})
window.addEventListener('keydown',e=>{
 if(['ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(e.key))releaseSection()
})
main.addEventListener('pointerdown',e=>{
 const section=e.target.closest('.reportSection')
 if(section){pinnedSection=section.id;paintSection()}
})
function paintSection(){
 if(!el('body')||route!=='topic')return
 const links=main.querySelectorAll('[data-jump]')
 const atEnd=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-3
 let active='body'
 for(const link of links)if(el(link.dataset.jump).getBoundingClientRect().top<160)active=link.dataset.jump
 if(atEnd)active='supporters'
 if(pinnedSection)active=pinnedSection
 for(const link of links){
  const marked=link.dataset.jump===active
  link.classList.toggle('active',marked)
  if(marked)link.setAttribute('aria-current','location')
  else link.removeAttribute('aria-current')
 }
}
window.addEventListener('scroll',paintSection,{passive:true})
function queue(rows){
 main.innerHTML=pageTitle('专题审核')+(rows.map(t=>`<section class="reviewCard">
 ${eventDate(t)}<h2>${headline(t.title)}</h2>${coverView(t)}${coverCredit(t)}${articleView(t)}
 <div class="rowActions" data-version="${escape(t.version)}">${button('审核通过并公开','data-approve="'+t.id+'"')}<button class="plain" data-reject="${t.id}">驳回</button></div>
 </section>`).join('')||'<p class="hint">暂无待审核专题</p>')
}
const removeRow=(kind,row)=>`<button class="remove" data-kind="${kind}" data-remove="${row.id}" data-version="${escape(row.version)}">移除</button>`
function manage(data){
 currentManager=data
 if(data.state!=='approved'){main.innerHTML='<a class="back" href="#manage">← 我的专题</a>'+pageTitle(data.state==='pending'?'审核中':'申请未通过')+'<a class="primary" href="#edit/'+id+'">编辑专题</a>';return}
 const t=data.topic
 main.innerHTML=`<a class="back" href="#manage">← 我的专题</a>
 <div class="managerTitle"><div><small>专题管理</small>${heading(t)}</div>
 <div class="managerLinks"><a href="${topicLink(t)}">查看专题</a><a class="primary" href="#edit/${t.id}">编辑专题</a></div></div>
 <div class="workbench"><nav class="workTabs" aria-label="管理栏目"></nav>
 <div class="workMain">
 <section id="admin-tips"></section>
 <section id="admin-supporters"><h2>支持记录</h2><p class="hint">帮助内容和联系方式仅你可见。</p><div id="supportRecords"></div></section>
 <section id="admin-news">${newsBoard()}</section></div></div>`
 updateManager()
}
function updateManager(){
 const data=currentManager
 if(!data||!el('admin-tips'))return
 const count=data.tips.filter(t=>t.state==='pending').length
 main.querySelector('.workTabs').innerHTML=[['tips','投稿审核',count],['supporters','支持记录',data.supporters.length],['news','新闻管理',data.pendingNews?.length]].map(([key,label,n])=>`<button type="button" data-pane="${key}" aria-pressed="${key===adminPane}">${label}${n?' <small>'+n+'</small>':''}</button>`).join('')
 for(const section of main.querySelectorAll('.workMain>section'))section.hidden=section.id!=='admin-'+adminPane
 const filtered=data.tips.filter(t=>filter==='all'||filter===t.state)
 el('admin-tips').innerHTML=`<div class="sectionTitle"><h2>投稿审核</h2><div class="filters"><button type="button" id="checkTips" aria-label="刷新投稿" title="刷新投稿">${icon('refresh')}</button><select id="stateFilter" aria-label="投稿状态">${Object.entries({all:'全部投稿',...tipStates}).map(([state,label])=>`<option value="${state}" ${state===filter?'selected':''}>${label}</option>`).join('')}</select></div></div>
 <p class="hint">通过后正文和全部附件都会公开。审核前请核实内容，检查个人信息。附件未经安全扫描。</p>
 ${filtered.map(t=>tipRow(t,false)).join('')||'<p class="emptyLine">没有对应的投稿</p>'}`
 bindTipGallery(el('admin-tips'),filtered,false)
 el('stateFilter').onchange=e=>{filter=e.target.value;updateManager()}
 el('supportRecords').innerHTML=supporterRows(data.supporters,false)||'<p class="emptyLine">暂无支持记录</p>'
 renderNewsBoard(data)
}
function skeleton(action){
 const row='<div class="lines"><i></i><i></i><i></i><i></i></div>'
 // Start reading the known public lede while the complete article arrives.
 if(action==='view'){
  const item=reader.peek('list')?.data.topics.find(t=>String(t.eventNo)===eventNo)
  if(item){
   document.title=item.title+' · 维权联盟'
   return `<div class="report waiting" aria-busy="true"><div class="headline">${heading(item)}
    <div class="topicMeta">${eventDate(item)}<i></i></div></div>
    <div class="reading"><aside class="rail">${row}</aside><div class="reportMain">
     ${coverView(item,true)}${coverCredit(item)}<div class="article"><p>${intro(item)}</p></div>${row}
    </div></div></div>`
  }
 }
 const feature='<div class="loading"><div class="bone"></div>'+row+'</div>'
 if(action==='list')return feedPlaceholder
 const content=(action==='view'?row+feature:row)+'<div class="ghostRows">'+row+row+'</div>'
 return '<div class="placeholder" role="status" aria-label="正在载入" aria-busy="true">'+content+'</div>'
}
function viewKey(action){
 if(action==='view'||action==='supporters')return {id:eventNo}
 return action==='manage'||action==='edit'?{id}:{}
}
function changedTopic(target){
 const card=[currentView?.topic,currentManager?.topic,...topics].find(t=>t?.id===target)
 reader.invalidateTopic(target,card?.eventNo)
}
// Rotating Storage signatures are not editorial changes.
const pageContent=data=>JSON.stringify(data,(key,value)=>key==='images'&&!Array.isArray(value)?undefined:value)
function present(action,data,refresh=false){
 if(action==='view'||action==='supporters')id=data.topic.id
 if(action==='list'){topics=data.topics;listing()}
 if(action==='view'){
  if(refresh&&currentView){
   if(['story','title','day','cover','coverCaption','request','source'].some(k=>data.topic[k]!==currentView.topic[k])||JSON.stringify(data.topic.blocks)!==JSON.stringify(currentView.topic.blocks)){
    if(!main.querySelector('dialog[open]')&&!main.querySelector('form[data-started]'))showTopic(data)
   }else updateParticipation(data)
  }else showTopic(data)
 }
 if(action==='supporters')allSupportersPage(data)
 if(action==='mine')mine(data.topics)
 if(action==='queue')queue(data.topics)
 if(action==='manage'){
  if(refresh&&data.state==='approved'&&el('admin-tips')){currentManager=data;updateManager()}
  else manage(data)
 }
}
function routeAction(){
 return ({home:'list',saved:'list',topic:'view',supporters:'supporters',review:'queue',edit:'edit',manage:id?'manage':'mine'})[route]
}
async function render(){
 for(const d of document.querySelectorAll('dialog[open]'))d.close()
 const rev=++revision
 tipPhotos.reset()
 const backToSupport=route==='supporters'&&location.hash==='#'+eventNo
 currentView=null;currentManager=null;isTopicManager=false
 releaseSection();drawer(false);window.scrollTo(0,0)
 const path=location.hash.slice(1)
 const match=path.match(/^([1-9][0-9]{0,9})(\/supporters)?$/)
 eventNo=match?.[1]||''
 ;[route,id='']=path.split('/')
 if(match){route=match[2]?'supporters':'topic';id=''}
 else if(route==='privacy')route='about'
 else if(!Object.hasOwn(links,route)||route==='supporters'||(route==='edit'&&!id)||
  (id&&(!['edit','manage'].includes(route)||!/^[a-f0-9-]{36}$/.test(id)))){
  route='home';id=''
  if(location.hash)history.replaceState(null,'','#home')
 }
 if(route!=='login')returnPage=''
 if(!session&&['review','manage','edit','password'].includes(route)){
  returnPage=location.hash;route='login';id='';history.replaceState(null,'','#login')
 }
 if(session&&route==='login'){route='manage';id='';history.replaceState(null,'','#manage')}
 if(route!=='home'){el('query').value='';el('searchBox').hidden=true;el('glass').setAttribute('aria-expanded','false')}
 document.title=(links[route]||'专题')+' · 维权联盟'
 navigation()
 try{
  if(!session&&['new','login'].includes(route)){authMode='login';loginPage();return}
  if(route==='new'){await compose();return}
  if(route==='about'){aboutPage();return}
  if(route==='password'){main.innerHTML='<div class="authBox"><h1>修改密码</h1>'+form('password',loginFields(true),'保存并重新登录')+'</div>';return}
  if(route==='review'&&!session.user.superadmin)throw Error('仅超级管理员可审核')
  const action=routeAction()
  const params=viewKey(action)
  if(route==='saved'&&!saved.size){listing();return}
  if(action==='manage'){adminPane='tips';filter='all'}
  let cache=reader.peek(action,params)
  if(!cache&&action==='supporters'){
   const view=reader.peek('view',params)?.data
   if(view)cache={data:{topic:view.topic,count:view.count,supporters:view.supporters},stale:true}
  }
  if(cache){
   if(action==='edit')await compose(cache.data.topic,cache.data.version,cache.data.state)
   else present(action,cache.data)
   if(rev!==revision)return
   if(backToSupport)jumpSection('supporters',true)
   if(!cache.stale&&!window.publicStart)return
  }else main.innerHTML=skeleton(action)
  try{
   const data=await reader.read(action,params)
   if(rev!==revision||reader.peek(action,params)?.data!==data)return
   if(cache&&pageContent(cache.data)===pageContent(data))return
   if(action==='edit'){
    if(!el('compose')?.dataset.dirty)await compose(data.topic,data.version,data.state)
   }else present(action,data,!!cache)
   if(backToSupport&&!cache)jumpSection('supporters',true)
  }catch(e){
   if(!cache||[401,403,404].includes(e.status))throw e
   if(rev===revision)main.insertAdjacentHTML('afterbegin','<p role="alert" class="refreshNote">暂时无法更新，当前显示上次内容。<button id="retry">重试</button></p>')
  }
 }catch(err){
  if(rev===revision)main.innerHTML=back+'<section class="empty"><p role="alert">'+feedback(err)+'</p>'+button('重新加载','id="retry"')+'</section>'
 }
}
const attachmentLimit = 2 * 1024 * 1024

async function compressImage(file,isCover=false){
 const limit=isCover?380000:attachmentLimit
 const src = URL.createObjectURL(file)
 const image = new Image()
 const canvas = document.createElement('canvas')
 try{
  image.src = src
  await image.decode()
  const {naturalWidth:w,naturalHeight:h} = image
  if(!w || !h) throw Error()
  // Bound canvas memory on phones, including long screenshots.
  let scale = Math.min(1, Math.sqrt(12000000/(w*h)), (isCover?1440:8192)/Math.max(w,h))
  const ctx = canvas.getContext('2d')
  const encode = (type,quality)=>new Promise(resolve=>canvas.toBlob(resolve,type,quality))
  for(let attempt=0;attempt<12;attempt++){
   canvas.width = Math.max(1,Math.round(w*scale))
   canvas.height = Math.max(1,Math.round(h*scale))
   ctx.imageSmoothingQuality = 'high'
   ctx.drawImage(image,0,0,canvas.width,canvas.height)
   if(file.type==='image/png' && attempt===0){
    const png = await encode('image/png')
    if(png?.size && png.size<=limit) return png
   }
   if(file.type==='image/png'||file.type==='image/webp'){
    ctx.globalCompositeOperation='destination-over'
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
   }
   let blob
   for(const quality of (isCover?[0.86,0.78,0.72]:[0.92,0.83,0.72])){
    blob = await encode('image/jpeg',quality)
    if(blob?.size && blob.size<=limit) return blob
    if(!blob?.size) break
   }
   // Redraw each resized copy from the original, never from a lossy intermediate.
   scale *= blob?.size ? Math.min(0.9,0.94*Math.sqrt(limit/blob.size)) : 0.7
  }
  throw Error()
 }catch{
  throw Error('图片读取或压缩失败，请换一张有效的 JPG 或 PNG 图片。')
 }finally{
  URL.revokeObjectURL(src)
  canvas.width=canvas.height=0
 }
}
async function attachment(file,out){
 if(!file?.name)return {}
 const extensions={'image/jpeg':'jpg','image/png':'png','application/pdf':'pdf'}
 if(!Object.hasOwn(extensions,file.type)||!file.size)throw Error('请选择非空的 JPG、PNG 或 PDF 文件')
 if(file.size>attachmentLimit){
  if(file.type==='application/pdf')throw Error('PDF 文件不能超过 2 MB')
  out.textContent='正在本机压缩图片…'
  file=await compressImage(file)
 }
 if(!file.size||file.size>attachmentLimit)throw Error('图片压缩失败，请更换文件')
 const data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(Error('读取文件失败'));r.readAsDataURL(file)})
 return {ext:extensions[file.type],file:data.split(',')[1]}
}
main.onsubmit=async event=>{
 event.preventDefault()
 const f=event.target,submit=f.querySelector('button[type=submit]')||f.querySelector('button'),out=f.querySelector('output')
 if(!submit||submit.disabled||expired())return
 const b=Object.fromEntries(new FormData(f)),rev=revision,target=id
 const dialog=f.closest('dialog')
 const lock=on=>{
  f.dataset.busy=on?'yes':''
  submit.disabled=on
  if(dialog){
   dialog.querySelector('[data-close]').disabled=on
   const manageButton=dialog.querySelector('[data-tip-access]')
   if(manageButton)manageButton.disabled=on
   for(const item of f.querySelectorAll('input,textarea,button[data-unpick]'))item.disabled=on
  }
 }
 lock(true);out.textContent='提交中…'
 try{
  switch(f.getAttribute('id')){
   case 'auth':{
    if(authMode==='register'&&b.password!==b.confirm)throw Error('两次输入的密码不一致')
    const data=await api(authMode,{name:b.name,password:b.password})
    if(rev!==revision){request('logout',{},data.token).catch(()=>{});return}
    reader.clearPrivate()
    lastCheck=Date.now()
    session={token:data.token,user:data.user,until:lastCheck+idleMs}
    remember();armIdle();authMode='login'
    if(returnPage)history.replaceState(null,'',returnPage)
    render();break
   }
   case 'password':{
    if(b.newPassword!==b.confirm)throw Error('两次输入的密码不一致')
    await api('password',{password:b.password,newPassword:b.newPassword})
    if(rev===revision)signOut('密码已修改，请重新登录',false)
    break
   }
   case 'compose':{
    const result=await f.publish()
    reader.invalidate('mine');reader.invalidate('queue')
    if(result.state==='approved'){
     reader.invalidate('list')
     reader.invalidateTopic(result.id,result.eventNo)
     if(rev===revision){
      history.replaceState(null,'',topicLink(result))
      render()
     }
    }else{
     changedTopic(result.id)
     if(rev===revision)receipt()
    }
    break
   }
   case 'support':{
    b.nick=b.nick.trim()
    if(!/[^\s\p{Cf}]/u.test(b.nick))throw Error('请填写昵称')
    const count=currentView.count+1
    const result=await api('support',{...b,id:target,visible:true})
    changedTopic(target)
    reader.updateSupportCount(target,count)
    if(rev!==revision)return
    const own=result.supporter||{nick:b.nick,job:b.job.trim(),message:b.message.trim()}
    const supporters=[own,...currentView.supporters].sort((a,b)=>(b.priority||0)-(a.priority||0)).slice(0,30)
    const data={...currentView,count,supporters}
    reader.set('view:'+data.topic.eventNo,data)
    updateParticipation(data)
    sent(f,'已支持。')
    dialog.addEventListener('close',()=>{if(rev===revision){jumpSection('supporters',true);resetDialog('support')}},{once:true})
    break
   }
   case 'tip':{
    const result=await f.transfer(target,b,rev)
    reader.invalidate('manage',{id:target})
    if(rev!==revision||!result)return
    tipReceipt(f,result)
    dialog.addEventListener('close',()=>{if(rev===revision)resetDialog('tip')},{once:true})
    break
   }
   case 'newsWatch':{
    await configureNews(f,b,target,rev)
    break
   }
   case 'collect':{
    const data=await api('collect',{id:target,...b})
    if(rev!==revision)return
    const note=data.errors?.length?'暂不可用的来源有'+data.errors.map(e=>e.source).join('、'):''
    out.textContent=[data.items.length?'':'未找到新报道',note].filter(Boolean).join('。')
    el('candidates').replaceChildren()
    for(const n of data.items){
     const node=document.createElement('div');node.className='candidate';node.innerHTML=news(n)+'<button class="outside">填入草稿</button>'
     node.querySelector('button').onclick=()=>{for(const [k,v] of Object.entries(n))el('news').elements[k].value=v;el('news').scrollIntoView()}
     el('candidates').append(node)
    }
    break
   }
   case 'news':{
    await api('news',{id:target,...b})
    changedTopic(target)
    if(rev===revision){
     f.reset();out.textContent='报道已发布。'
     const rows=await reader.read('manage',{id:target})
     if(rev===revision){currentManager=rows;updateManager()}
    }
    break
   }
  }
 }catch(e){
  out.textContent=e.name==='TypeError'||e.name==='TimeoutError'?'网络连接失败，请重试。':e.message
  if(out.isConnected)out.scrollIntoView({block:'nearest'})
 }
 finally{lock(false)}
}
function resetDialog(kind){
 const template=document.createElement('template')
 template.innerHTML=intakeForms()
 el(kind+'Dialog')?.remove()
 main.append(template.content.querySelector('#'+kind+'Dialog'))
 wireIntake()
}
document.addEventListener('click',async event=>{
 const btn=event.target.closest('button')
 const drop=document.querySelector('.accountDrop[open]')
 if(drop&&!event.target.closest('.accountDrop summary'))drop.open=false
 if(drawerOpen&&!event.composedPath().includes(el('menu'))&&!event.target.closest('button#profile'))drawer(false)
 if(!btn||btn.type==='submit'&&btn.form)return
 const d=btn.dataset,rev=revision,target=id
 if(d.jump){jumpSection(d.jump);return}
 if(d.save){
  if(saved.has(d.save))saved.delete(d.save);else saved.add(d.save)
  try{localStorage.setItem('ru-topics',JSON.stringify([...saved]))}catch{}
  const on=saved.has(d.save)
  btn.setAttribute('aria-pressed',String(on));btn.title=on?'取消收藏':'收藏'
  btn.setAttribute('aria-label',btn.title)
  if(btn.id==='bookmark')btn.querySelector('span').textContent=on?'已收藏':'收藏'
  if(route==='saved')listing()
  return
 }
 if(d.invite){showIntake(d.invite);return}
 if(d.file){await openFile(btn);return}
 if(btn.id==='retry'){
  const action=routeAction()
  if(action)reader.invalidate(action,viewKey(action))
  render();return
 }
 if(d.mode&&!session&&['new','login'].includes(route)){
  if(el('auth')?.querySelector('button').disabled||authMode===d.mode){el('auth')?.elements.name.focus();return}
  authMode=d.mode;loginPage();el('auth').elements.name.focus();return
 }
 if(!session||expired())return
 if(btn.id==='checkTips'){
  btn.disabled=true
  try{
   const data=await reader.read('manage',{id:target})
   if(rev===revision&&data.state==='approved'&&reader.peek('manage',{id:target})?.data===data){currentManager=data;updateManager()}
  }catch(err){if(rev===revision)alert(err.message)}
  finally{btn.disabled=false}
  return
 }
 if(btn.id==='logout'){if(canLeaveEditor())signOut();return}
 if(btn.id==='syncNews'){
  try{await fetchNewsNow(target,rev)}
  catch(e){if(rev===revision)el('newsWatch').querySelector('output').textContent=e.message}
  return
 }
 if(d.pin){choosePriority(btn);return}
 if(d.pane){adminPane=d.pane;updateManager();return}
 if(!d.approve&&!d.reject&&!d.remove&&!d.reviewTip&&!d.publishNews)return
 btn.disabled=true
 try{
  if(d.approve||d.reject){
   if(!confirm(d.approve?'确认审核通过并公开全部申请内容？':'确认驳回该申请？'))return
   const key=d.approve||d.reject
   const extra=d.approve?await reviewPreview(btn.closest('section').querySelector('.topicCover')):{}
   if(rev!==revision||!btn.isConnected)return
   await api('decide',{id:key,version:btn.closest('[data-version]').dataset.version,state:d.approve?'approved':'rejected',...extra})
   changedTopic(key);reader.invalidate('list');reader.invalidate('mine');reader.invalidate('queue')
   if(rev===revision)btn.closest('section').replaceChildren(d.approve?'已通过并公开':'已驳回')
  }else if(d.reviewTip){
   const prompt={approved:'确认公开这条投稿的正文和全部附件？',rejected:'驳回后这条投稿不会公开，确认驳回？',withdrawn:'确认撤下正文和全部附件？'}
   if(!confirm(prompt[d.state]))return
   await api('moderateTip',{id:target,row:d.reviewTip,state:d.state,version:d.version})
   changedTopic(target)
   if(rev===revision){
    const item=currentManager.tips.find(t=>t.id===d.reviewTip)
    if(item)item.state=d.state
    updateManager()
   }
  }else if(d.publishNews){
   if(!confirm('确认将这条报道公开到新闻追踪？'))return
   await api('publishNews',{id:target,row:d.publishNews})
   if(rev===revision)await refreshNews(target,rev)
   else changedTopic(target)
  }else if(d.remove){
   const question=d.kind==='news'?'删除这条报道？以后自动获取会跳过它。':'确定移除这条记录及其附件？此操作无法撤销。'
   if(!confirm(question))return
   const count=d.kind==='support'?currentManager.supporters.filter(s=>s.visible===true&&s.id!==d.remove).length:null
   await api('remove',{id:target,kind:d.kind,row:d.remove,version:d.version})
   changedTopic(target)
   if(count!==null)reader.updateSupportCount(target,count)
   if(rev===revision){
    const key={tip:'tips',support:'supporters',news:'news'}[d.kind]
    currentManager[key]=currentManager[key].filter(row=>row.id!==d.remove)
    if(d.kind==='news')currentManager.pendingNews=(currentManager.pendingNews||[]).filter(row=>row.id!==d.remove)
    updateManager()
   }
  }
 }catch(err){
  if(rev===revision){
   alert(err.message)
   if([403,409].includes(err.status)){changedTopic(target);reader.invalidate('queue');render()}
  }
 }finally{btn.disabled=false}
})
el('query').oninput=()=>{
 if(route!=='home'){location.hash='home'}
 else if(el('feed'))listing()
}
main.addEventListener('input',event=>{const f=event.target.closest('form');if(f)f.dataset.started='1'})
// Request details only when the reader is about to open a specific topic.
function warmTopic(event){
 const link=event.target.closest('a[href^="#"]')
 if(!link||navigator.connection?.saveData)return
 const match=link.hash.match(/^#([1-9][0-9]{0,9})(\/supporters)?$/)
 if(!match)return
 const params={id:match[1]},action=match[2]?'supporters':'view'
 if(!reader.peek(action,params))reader.read(action,params).catch(()=>{})
}
for(const event of ['pointerover','pointerdown','focusin'])main.addEventListener(event,warmTopic)
function canLeaveEditor(){
 return !el('compose')?.dataset.dirty||confirm('本页有未提交的内容，确定离开吗？')
}
window.addEventListener('beforeunload',e=>{
 if(el('compose')?.dataset.dirty){e.preventDefault();e.returnValue=''}
})
window.onhashchange=e=>{
 if(!canLeaveEditor()){history.replaceState(null,'',e.oldURL);return}
 render()
}
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  const drop=document.querySelector('.accountDrop[open]')
  if(drop){drop.open=false;drop.querySelector('summary').focus()}
  drawer(false)
  if(!el('searchBox').hidden)searchPanel(false)
 }
 if(e.key==='/'&&!el('compose')&&!document.querySelector('dialog[open]')&&!e.target.isContentEditable&&!e.target.matches('input,textarea,select')){
  e.preventDefault();searchPanel(true)
 }
})
window.addEventListener('pageshow',ev=>{if(ev.persisted){session=null;start()}})
start()
