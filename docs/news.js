function newsBoard(){
 const choices=`<label>自动获取<select name="mode">
   <option value="off">关闭</option>
   <option value="review" selected>获取后放入待公开</option>
   <option value="publish">获取后直接公开</option>
  </select></label>`
 return `<div class="watchHeader"><h2>新闻追踪</h2><button type="button" id="syncNews" class="plain" hidden>${icon('refresh')}立即获取</button></div>
  ${form('newsWatch',choices+field('keyword','关键词',80)+
  '<p>约每 30 分钟检查一次。关键词用空格分隔，将发送至 Google 新闻和必应，请勿输入私人信息。</p>','保存设置')}
  <div id="watchStatus" role="status"></div>
  <details class="manualNews"><summary>手动搜索或添加报道 ${icon('down')}</summary>
   <div class="manualColumns">
    <div>${form('collect','<h2>搜索报道</h2>'+field('keyword','关键词',80,true),'搜索报道')}<div id="candidates"></div></div>
    ${form('news','<h2>添加报道</h2>'+field('title','报道标题',180,true)+field('publisher','媒体名称',60,true)+field('day','报道日期',10,true,'date')+field('url','原文网址',1500,true,'url')+area('summary','简述进展',600),'确认发布')}
   </div>
  </details>
  <section class="newsSet" id="newsQueue"></section>
  <section class="newsSet" id="reported"></section>`
}
function displayWatch(w){
 const status=el('watchStatus')
 if(w.mode==='off'){status.textContent='';return}
 const mode=w.mode==='review'?'待公开':'直接公开'
 const last=w.lastAt?'上次获取 '+stamp(w.lastAt):'等待首次获取'
 const result=w.failed?'新闻源暂时不可用，稍后自动重试':w.lastAt?'新增 '+w.added+' 条 · '+w.sources.join('、'):''
 status.textContent=[mode,last,result].filter(Boolean).join('　')
}
function newsControls(n,pending){
 return `<div class="newsItem">${news(n)}
  <div class="rowActions">${pending?button('公开','type="button" data-publish-news="'+n.id+'"'):''}
   <button class="remove" data-kind="news" data-remove="${n.id}">删除</button></div>
 </div>`
}
function renderNewsBoard(data){
 const watch=data.tracking||{mode:'review',keyword:''}
 const f=el('newsWatch')
 if(!f.dataset.started){
  f.elements.mode.value=watch.mode
  f.elements.keyword.value=watch.keyword
 }
 const fields=()=>{
  const disabled=f.elements.mode.value==='off'
  f.elements.keyword.disabled=disabled
  f.elements.keyword.required=!disabled
  f.elements.keyword.placeholder=disabled?'选择获取方式后填写':'多个关键词用空格分隔'
  el('syncNews').hidden=watch.mode==='off'||!!f.dataset.started
 }
 f.oninput=()=>{f.dataset.started='yes';fields()}
 fields()
 displayWatch(watch)
 const pending=data.pendingNews||[]
 el('newsQueue').innerHTML='<h2>待公开（'+pending.length+'）</h2>'+(pending.map(n=>newsControls(n,true)).join('')||'<p class="hint">暂无待公开报道</p>')
 el('reported').innerHTML='<h2>已公开（'+data.news.length+'）</h2>'+(data.news.map(n=>newsControls(n,false)).join('')||'<p class="hint">暂无报道</p>')
}
async function refreshNews(target,rev){
 changedTopic(target)
 const data=await reader.read('manage',{id:target})
 if(rev!==revision||reader.peek('manage',{id:target})?.data!==data)return
 currentManager=data
 updateManager()
}
async function fetchNewsNow(target,rev){
 const f=el('newsWatch'),b=el('syncNews'),status=f.querySelector('output')
 const save=f.querySelector('[type=submit]')
 b.disabled=true;save.disabled=true
 status.textContent='正在获取报道…'
 try{
  const result=await api('syncNews',{id:target})
  if(rev!==revision)return
  status.textContent=result.skipped?'正在获取，请稍后刷新。':''
  await refreshNews(target,rev)
 }finally{b.disabled=false;save.disabled=false}
}
async function configureNews(f,values,target,rev){
 const output=f.querySelector('output')
 if(values.mode==='publish'&&!confirm('后续匹配的报道将直接向访客公开，已有待公开报道仍需手动处理。确认开启？')){
  output.textContent=''
  return
 }
 f.inert=true
 try{
  const data=await api('setNewsWatch',{id:target,mode:values.mode,keyword:values.keyword})
  reader.invalidate('manage',{id:target})
  if(rev!==revision)return
  delete f.dataset.started
  currentManager.tracking=data.tracking
  renderNewsBoard(currentManager)
  if(data.tracking.mode==='off')output.textContent='自动获取已关闭。'
  else await fetchNewsNow(target,rev)
 }finally{f.inert=false}
}
