// Feed settings and rejected candidates are only returned to the owner.
export function newsService(db,hash,request=fetch){
 const stop=(status,message)=>{throw Object.assign(Error(message),{status})}
 const conflict=()=>stop(409,'新闻已更新，请刷新后重试')
 const watchId=id=>'news-watch-'+id
 const iso=ms=>new Date(ms).toISOString()
 const localDay=ms=>iso(ms+8*3600000).slice(0,10)
 const minutes=n=>n*60000
 const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'')
 const cleanURL=value=>{
  const u=new URL(value)
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Invalid news URL')
  u.hash=''
  for(const k of [...u.searchParams.keys()])if(/^(utm_.*|gclid|fbclid|spm|msclkid)$/i.test(k))u.searchParams.delete(k)
  return u.href
 }
 const keyword=s=>{
  const q=typeof s==='string'?s.trim().replace(/\s+/g,' '):''
  if(!normalize(q)||q.length>80)stop(400,'请输入不超过 80 个字的新闻关键词')
  return q
 }
 // Only published titles are eligible. Explicit owner preferences always win,
 // even when the owner deliberately disabled automatic collection.
 function suggestedKeyword(title){
  const clean=title.normalize('NFKC')
    .replace(/https?:\/\/\S+|[^\s@]+@[^\s@]+|\d{7,}/gi,' ')
    .replace(/(?:\d{4}年)?\d{1,2}月\d{1,2}日/g,' ')
    .replace(/^(?:关于|投诉|曝光|举报)\s*/,'')
  const subject=clean.split(/[，,。！？!?:：；;|｜]/u).find(x=>normalize(x).length>1)||clean
  const pieces=subject.match(/\d{1,3}岁|[a-z0-9]+|\p{Script=Han}+|[\p{L}\p{N}]+/giu)||[]
  const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'word'}):null
  const words=[]
  for(const part of pieces){
   if(!segmenter||!/^\p{Script=Han}{3,}$/u.test(part)){words.push(part);continue}
   let pending=''
   for(const {segment} of segmenter.segment(part)){
    pending+=segment
    if(pending.length>=2){words.push(pending);pending=''}
   }
   if(pending&&words.length)words[words.length-1]+=pending
  }
  const unique=[...new Set(words.filter(x=>!['事件','专题','情况','问题','关于'].includes(x)))]
  return (unique.slice(0,3).join(' ')||pieces.join(' ')).slice(0,80).trim()
 }
 async function ensureTracking(topic){
  if(topic.state!=='approved')return
  const key=watchId(topic.id)
  const old=await db.get(key,'newsWatch')
  if(old&&(!old.automaticKeyword||old.mode==='off'||Date.parse(old.lockedUntil)>Date.now()))return old
  const q=suggestedKeyword(topic.title)
  if(!q||old?.keyword===q)return old
  const record={id:key,state:crypto.randomUUID(),mode:'review',keyword:q,automaticKeyword:true,
    nextAt:iso(Date.now()),lastAt:null,added:0,failed:false}
  if(old){
   if(!await db.changeNews(topic.id,'newsWatch',old,record))return db.get(key,'newsWatch')
  }else{
   try{await db.add('newsWatch',topic.id,record)}
   catch(e){if(e.status===409)return db.get(key,'newsWatch');throw e}
  }
  return record
 }
 const display=({id,title,url,day,publisher,summary,created})=>({id,title,url,day,publisher,summary:summary||'',created})
 const sort=items=>items.map(display).sort((a,b)=>b.day.localeCompare(a.day))
 const published=items=>sort(items.filter(n=>!n.state||n.state==='published'))
 const settings=w=>({mode:w?.mode||'review',keyword:w?.keyword||'',lastAt:w?.lastAt||null,
  nextAt:w?.nextAt||null,added:w?.added||0,failed:!!w?.failed,sources:w?.sources||[]})
 async function management(topic){
  const [w,items]=await Promise.all([ensureTracking(topic),db.list('news',topic.id)])
  return {news:published(items),pendingNews:sort(items.filter(n=>n.state==='pending')),tracking:settings(w)}
 }
 async function keys(id,n){
  if(n.state==='removed')return [n.linkHash,n.titleHash]
  const linkHash=await hash(id+':'+cleanURL(n.url))
  const name=normalize(n.title)
  const titleHash=name.length>=8?await hash(id+':title:'+name):null
  return [linkHash,titleHash]
 }
 async function known(id){
  const items=await db.list('news',id)
  const result=new Set()
  for(const n of items){
   const [urlKey,titleKey]=await keys(id,n)
   result.add(urlKey)
   if(titleKey)result.add(titleKey)
  }
  return result
 }
 async function candidates(id,items){
  const seen=await known(id),out=[]
  for(const n of items){
   const [urlKey,titleKey]=await keys(id,n)
   if(seen.has(urlKey)||titleKey&&seen.has(titleKey))continue
   seen.add(urlKey)
   if(titleKey)seen.add(titleKey)
   out.push({...n,id:urlKey})
  }
  return out
 }
 const decode=s=>s.replace(/<!\[CDATA\[|\]\]>/g,'').replace(/&(amp|quot|apos|lt|gt|nbsp|#x[\da-f]+|#\d+);/gi,(_,entity)=>{
  const name=entity.toLowerCase()
  if(name[0]!=='#')return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}[name]
  const cp=name[1]==='x'?parseInt(name.slice(2),16):parseInt(name.slice(1),10)
  return cp>0&&cp<=0x10ffff?String.fromCodePoint(cp):''
 }).trim()
 const plain=s=>decode(s).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()
 async function readSource(feed,terms){
  const response=await request(feed.url,{
   headers:{'Accept':'application/rss+xml, application/xml, text/xml, */*;q=0.2','Accept-Language':'zh-CN,zh;q=0.9,en;q=0.5'},
   signal:AbortSignal.timeout(10500)
  })
  if(!response.ok)throw Error('HTTP '+response.status)
  const xml=await response.text()
  if(xml.length>3000000||!/<(?:rss|rdf:RDF)\b/i.test(xml)||!/<\/channel>/i.test(xml))throw Error('Invalid feed')
  const rows=[]
  for(const [,block] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)){
   const tag=key=>block.match(new RegExp('<'+key+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+key+'>','i'))?.[1]||''
   try{
    const target=new URL(decode(tag('link')))
    const link=cleanURL(feed.name==='必应'&&target.hostname.endsWith('.bing.com')?target.searchParams.get('url')||target.href:target.href)
    if(link.length>1500)continue
    const publisher=(plain(tag('News:Source')||tag('source'))||feed.publisher||new URL(link).hostname).slice(0,60)
    const headline=plain(tag('title'))
    const title=(headline.endsWith(' - '+publisher)?headline.slice(0,-publisher.length-3):headline).trim().slice(0,180)
    if(!title)continue
    const body=normalize(title+' '+plain(tag('description')))
    if(!terms.every(s=>body.includes(s)))continue
    const d=Date.parse(decode(tag('pubDate')||tag('dc:date')))
    if(!Number.isFinite(d)||d>Date.now()+minutes(60))continue
    rows.push({title,url:link,publisher,day:localDay(d),summary:''})
   }catch{continue}
  }
  return rows
 }
 async function search(input,automatic=false,diagnose=false){
  const value=keyword(input),q=encodeURIComponent(value)
  const feeds=[
   {name:'Google 新闻',url:'https://news.google.com/rss/search?q='+q+'&hl=zh-CN&gl=CN&ceid=CN:zh-Hans'},
   {name:'必应',url:'https://www.bing.com/news/search?q='+q+'&format=rss'},
   {name:'中国新闻网',publisher:'中国新闻网',url:'https://www.chinanews.com.cn/rss/society.xml'},
   {name:'德国之声',publisher:'德国之声',url:'https://rss.dw.com/rdf/rss-chi-all'},
   {name:'BBC 中文',publisher:'BBC 中文',url:'https://feeds.bbci.co.uk/zhongwen/simp/rss.xml'}
  ]
  const terms=value.split(' ').map(normalize).filter(Boolean)
  const results=await Promise.allSettled(feeds.map(f=>readSource(f,automatic||f.publisher?terms:[])))
  const sources=feeds.filter((_,i)=>results[i].status==='fulfilled').map(f=>f.name)
  const errors=results.flatMap((r,i)=>{
   if(r.status==='fulfilled')return []
   const reason=r.reason?.message||''
   const detail=/^(HTTP \d{3}|Invalid feed)$/.test(reason)?reason:r.reason?.name==='TimeoutError'?'timeout':'unavailable'
   return [{source:feeds[i].name,reason:detail}]
  })
  if(!sources.length&&!diagnose)stop(502,'新闻源暂不可用，请稍后重试')
  const items=results.flatMap(r=>r.status==='fulfilled'?r.value:[]).sort((a,b)=>b.day.localeCompare(a.day))
  return {sources,items,errors}
 }
 async function collect(id,input){
  const {items,sources,errors}=await search(input)
  return {sources,errors,items:(await candidates(id,items)).slice(0,10).map(({title,url,publisher,day})=>({title,url,publisher,day}))}
 }
 async function configure(id,b){
  if(!['off','review','publish'].includes(b.mode))stop(400,'请选择获取方式')
  const old=await db.get(watchId(id),'newsWatch')
  if(old?.lockedUntil&&Date.parse(old.lockedUntil)>Date.now())stop(409,'正在获取新闻，请稍后修改')
  const q=b.mode==='off'?old?.keyword||'':keyword(b.keyword)
  const record={id:watchId(id),state:crypto.randomUUID(),mode:b.mode,keyword:q,
    nextAt:b.mode==='off'?null:iso(Date.now()),lastAt:null,added:0,failed:false}
  if(!old)await db.add('newsWatch',id,record)
  else if(!await db.changeNews(id,'newsWatch',old,record))conflict()
  return {tracking:settings(record)}
 }
 async function sync(topic,token=null){
  const id=topic.id
  const current=await db.get(watchId(id),'newsWatch')
  if(token!==null&&(!token||current?.state!==token))stop(403,'无效的更新请求')
  if(!current||current.mode==='off')stop(400,'请先开启新闻追踪')
  const start=Date.now()
  if(Date.parse(current.lockedUntil)>start||token!==null&&Date.parse(current.nextAt)>start)return {tracking:settings(current),skipped:true}
  const leased={...current,state:crypto.randomUUID(),lockedUntil:iso(start+minutes(3))}
  if(!await db.changeNews(id,'newsWatch',current,leased))conflict()
  let sources=[],count=0,failed=false
  try{
   const results=await search(current.keyword,true)
   sources=results.sources
   const rows=await candidates(id,results.items.filter(n=>n.day>=topic.day&&n.day<=localDay(Date.now())))
   const state=current.mode==='publish'?'published':'pending'
   for(const item of rows.slice(0,15)){
    try{
     await db.add('news',id,{...item,state,created:iso(Date.now())})
     count++
    }catch(e){if(e.status!==409)throw e}
   }
  }catch{failed=true}
  const next={...leased,state:crypto.randomUUID(),lastAt:iso(Date.now()),nextAt:iso(Date.now()+minutes(failed?10:30)),lockedUntil:null,added:count,sources,failed}
  if(!await db.changeNews(id,'newsWatch',leased,next))conflict()
  return {tracking:settings(next)}
 }
 async function publish(id,row){
  const old=await db.newsItem(id,row)
  if(!old||old.state!=='pending')conflict()
  if(!await db.changeNews(id,'news',old,{...old,state:'published'}))conflict()
  return {ok:true}
 }
 async function remove(id,row){
  const old=await db.newsItem(id,row)
  if(!old||old.state==='removed')stop(404,'报道不存在')
  const [linkHash,titleHash]=await keys(id,old)
  if(!await db.changeNews(id,'news',old,{id:old.id,state:'removed',linkHash,titleHash}))conflict()
  return {ok:true}
 }
 async function manual(id,n){
  const [candidate]=await candidates(id,[n])
  if(!candidate)stop(409,'这条报道已收录或曾被删除')
  await db.add('news',id,{...candidate,state:'published',created:iso(Date.now())})
  return {ok:true}
 }
 return {published,management,ensureTracking,configure,sync,collect,publish,remove,manual,preview:async keyword=>{
  const {items,sources,errors}=await search(keyword,false,true)
  return {items:items.slice(0,10),sources,errors}
 }}
}
