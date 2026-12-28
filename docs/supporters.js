let isTopicManager=false
function supporterRows(rows,open){
 return rows.map(s=>{
  const canPin=open?isTopicManager:s.visible===true
  const priority=s.priority||0
  const mark=priority&&!canPin?'<span class="pinMark" title="已置顶" aria-label="已置顶">'+icon('pin')+'</span>':''
  const pin=canPin?`<button type="button" class="pinLink" data-pin="${escape(s.id)}" data-priority="${priority}">
    ${icon('pin')}${priority?'已置顶 · '+priority:'置顶'}</button>`:''
  return `<div class="entry comment">
   <div class="commentHead"><div class="byline">${mark}<b>${escape(s.nick||'匿名支持者')}</b>${s.job?'<span>'+escape(s.job)+'</span>':''}</div>${pin}</div>
   ${s.message?'<p class="prose">'+escape(s.message)+'</p>':''}
   ${open?'':`<div class="privateDetails">
   ${s.help?'<p class="prose"><b>可提供的帮助</b>　'+escape(s.help)+'</p>':''}
   ${Object.entries({email:'邮箱',qq:'QQ',wechat:'微信',phone:'手机号'}).filter(([k])=>s.contact[k]).map(([k,l])=>'<div>'+l+'　'+escape(s.contact[k])+'</div>').join('')}
   </div>${removeRow('support',s)}`}
  </div>`
 }).join('')
}
function renderSupporters(data){
 const all=route==='supporters'
 el('total').textContent='（'+data.count+'人）'
 if(!all){
  el('allSupporters').hidden=data.count<=30
  el('inviteSupport').hidden=data.count>30
 }
 el('comments').innerHTML=supporterRows(all?data.supporters:data.supporters.slice(0,30),true)||'<p class="hint">暂无支持者</p>'
}
function allSupportersPage(data){
 currentView=data
 const t=data.topic
 document.title='支持者 · '+t.title+' · 维权联盟'
 main.innerHTML=`<section class="supporterDirectory">
  <a class="back" href="${topicLink(t)}">${icon('back')}返回专题</a>
  <div class="pageTitle"><h1>支持者<span id="total"></span></h1><a id="ownerLink" hidden href="#manage/${t.id}">管理专题 →</a></div>
  <a class="sourceTopic" href="${topicLink(t)}">${escape(t.title)}</a>
  <div id="comments"></div>
 </section>`
 renderSupporters(data)
 ownerControl(t)
}
function ownerControl(t){
 const link=el('ownerLink')
 if(!link||!session)return
 const user=session,rev=revision
 const check=data=>{
  if(!link.isConnected||rev!==revision||user!==session)return
  isTopicManager=data.topics.some(row=>row.id===t.id)
  link.hidden=!isTopicManager
  if(el('exportPdf'))el('exportPdf').hidden=!isTopicManager
  if(isTopicManager)renderSupporters(currentView)
 }
 const cached=reader.peek('mine')
 if(cached)check(cached.data)
 else reader.read('mine').then(check).catch(()=>{})
}
function choosePriority(b){
 const target=id,row=b.dataset.pin,priority=Number(b.dataset.priority)
 const action=routeAction()
 const {dialog,renderForm,active}=actionDialog('priorityDialog')
 const caption=b.closest('.comment').querySelector('.byline b').textContent
 const options=Array.from({length:10},(_,i)=>{
  const n=10-i
  return `<option value="${n}" ${n===(priority||1)?'selected':''}>${n}${n===10?'（最高）':''}</option>`
 }).join('')
 renderForm(priority?'调整置顶':'置顶留言',`
   <p class="resultText">${escape(caption)}</p>
   <label>置顶优先级<select name="priority">${options}</select></label>
   <p class="hint">数字越大越靠前。同级按支持时间从新到旧排列。</p>
   <div class="confirmActions">
    ${priority?'<button class="remove" type="submit" data-unpin>取消置顶</button>':'<button class="plain" type="button" data-close>取消</button>'}
    <button type="submit" class="primary">${priority?'保存':'确认置顶'}</button>
   </div>`,async(f,submit)=>{
    const next=submit?.hasAttribute('data-unpin')?0:Number(f.elements.priority.value)
    if(next===priority){dialog.close();return}
    await api('pinSupport',{id:target,row,priority:next})
    changedTopic(target)
    if(!active())return
    const params=viewKey(action)
    const fresh=await reader.read(action,params)
    if(!active()||reader.peek(action,params)?.data!==fresh)return
    if(action==='manage'){currentManager=fresh;updateManager()}
    else if(action==='view')updateParticipation(fresh)
    else{currentView=fresh;renderSupporters(fresh)}
    dialog.close()
   })
}

// Called from the owner-only button on the public topic, never from a queue
// or from a private management response.
async function exportTopic(event){
 if(!session||expired()||!isTopicManager||route!=='topic')return
 const button=event.currentTarget,status=el('exportStatus'),rev=revision,owner=session
 const topicId=id,number=eventNo
 const current=()=>rev===revision&&session===owner&&isTopicManager&&button.isConnected
 const check=()=>{if(!current()||expired())throw Error('导出已停止')}
 const notify=message=>{if(current())status.textContent=message}
 const attachment=async(row,index)=>{
  check()
  const {content,ext}=await api('publicAttachment',{id:topicId,row,index})
  if(!['jpg','png'].includes(ext))throw Error('投稿附件已变化，请刷新后再导出')
  return new Blob([Uint8Array.from(atob(content),c=>c.charCodeAt(0))],{type:ext==='png'?'image/png':'image/jpeg'})
 }
 button.disabled=true
 notify('准备导出…')
 try{
  const [mine,data,renderer]=await Promise.all([
   api('mine'),reader.read('view',{id:number}),import('./export.js?edition6')
  ])
  check()
  if(!mine.topics.some(t=>t.id===topicId&&t.state==='approved')||data.topic.id!==topicId)throw Error('请用本专题管理员账号登录')
  const blob=await renderer.buildTopicPdf(data,{attachment,notify,check})
  check()
  const name=data.topic.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,' ').trim().slice(0,72)
  download(blob,(name||'专题'+number)+'.pdf')
  notify('PDF 已生成')
 }catch(error){
  notify(error.name==='TypeError'?'加载导出组件失败，请重试':error.message)
 }finally{button.disabled=false}
}
