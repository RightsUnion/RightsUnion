// Loaded only on an explicit export. Inputs are the public projection of the
// topic and approved images. No PDF or private manager response leaves the tab.
const red='#ad251f',ink='#211f1c',muted='#655f58',rule='#d6d0c7',width=495
const fontNames=['','reader','extended0','extended1','extended2','extended3','extended4']
const fonts=new Map()
let library,coverage
const asData=blob=>new Promise((resolve,reject)=>{
 const r=new FileReader()
 r.onload=()=>resolve(r.result)
 r.onerror=()=>reject(Error('读取文件失败'))
 r.readAsDataURL(blob)
})
async function file(url){
 for(let i=0;i<2;i++){
  try{
   const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(35000)})
   if(!r.ok)throw Error('文件加载失败')
   return await r.blob()
  }catch{if(i)throw Error('图片或字体下载失败，请重新导出')}
 }
}
function loadLibrary(){
 if(!library)library=new Promise((ok,fail)=>{
  const s=document.createElement('script')
  s.src='./vendor/pdfmake/pdfmake.min.js'
  s.onload=()=>ok(window.pdfMake)
  s.onerror=()=>{library=null;s.remove();fail(Error('PDF 组件加载失败，请重试'))}
  document.head.append(s)
 })
 return library
}
function font(name){
 if(!fonts.has(name))fonts.set(name,(async()=>{
  const fileName=name+'.woff'
  const [engine,blob]=await Promise.all([loadLibrary(),file('./vendor/serif/'+fileName)])
  const data=(await asData(blob)).split(',')[1]
  engine.addVirtualFileSystem({[fileName]:data})
  engine.addFonts({[name]:{normal:fileName,bold:fileName,italics:fileName,bolditalics:fileName}})
 })().catch(e=>{fonts.delete(name);throw e}))
 return fonts.get(name)
}
function fontMap(){
 if(!coverage)coverage=file('./vendor/serif/coverage.bin').then(b=>b.arrayBuffer()).then(b=>new Uint8Array(b)).catch(e=>{coverage=null;throw e})
 return coverage
}
function safeLink(string){
 if(!string)return undefined
 try{
  const u=new URL(string)
  if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)return u.href
 }catch{}
}
const plain=(v)=>String(v??'').replace(/\t/g,'    ').replace(/[\x00-\x08\x0b-\x1f]/g,'')
const line=(color=rule,w=width)=>({canvas:[{type:'line',x1:0,x2:w,y1:0,y2:0,lineWidth:.65,lineColor:color}]})

// Keep uncommon scripts and emoji visible even when the embedded CJK fonts
// have no outline for them. Rasterize only that paragraph, in short strips.
function fallbackText(text,size,color,alignment){
 const c=document.createElement('canvas'),ctx=c.getContext('2d')
 const scale=3,max=width*scale,leading=Math.round(size*scale*1.75)
 const face=size*scale+'px "PingFang SC","Microsoft YaHei",sans-serif'
 ctx.font=face
 const rows=[]
 for(const part of text.split('\n')){
  let line=''
  const tokens=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(part):part
  for(const t of tokens){
   const v=t.segment||t
   if(line&&ctx.measureText(line+v).width>max){rows.push(line);line=''}
   line+=v
  }
  rows.push(line)
 }
 const images=[]
 while(rows.length){
  const chunk=rows.splice(0,6)
  c.width=max;c.height=chunk.length*leading
  ctx.font=face
  ctx.textBaseline='middle';ctx.fillStyle=color
  ctx.textAlign=alignment||'left'
  const left=alignment==='center'?max/2:alignment==='right'?max:0
  chunk.forEach((s,i)=>ctx.fillText(s,left,(i+.5)*leading))
  images.push({image:c.toDataURL('image/png'),width})
 }
 c.width=c.height=0
 return {stack:images}
}

function typography(map,used){
 return (value,style={})=>{
  const {strong=false,...options}=style
  const runs=typeof value==='string'?[{text:value}]:value
  const content=[]
  for(const run of runs){
   const text=plain(run.text)
   let face='',chunk=''
   const flush=()=>{
    if(!chunk)return
    const link=safeLink(run.link)
    const segment={text:chunk,font:face}
    if(link)Object.assign(segment,{link,color:red,decoration:'underline'})
    if(run.underline)segment.decoration='underline'
    if(run.strike)segment.decoration='lineThrough'
    if(run.italic)segment.color=muted
    content.push(segment)
    chunk=''
   }
   for(const ch of text){
    const bit=ch==='\n'?1:map[ch.codePointAt(0)]
    if(!bit){
     const fallback=fallbackText(runs.map(r=>plain(r.text)).join(''),options.fontSize||11,options.color||ink,options.alignment)
     return {...fallback,margin:options.margin,headlineLevel:options.headlineLevel}
    }
    const name=(strong||run.bold)&&(bit&128)?'heading':fontNames[bit&127]
    used.add(name)
    if(name!==face){flush();face=name}
    chunk+=ch
   }
   flush()
  }
  return {text:content,...options}
 }
}

function articleText(ops,write){
 const out=[]
 let runs=[],order=0
 for(const op of ops){
  const a=op.attributes||{}
  const parts=op.insert.split('\n')
  parts.forEach((txt,i)=>{
   if(txt)runs.push({text:txt,...a})
   if(i===parts.length-1)return
   const heading=!!a.header
   if(a.list!=='ordered')order=0
   if(a.list)runs.unshift({text:a.list==='ordered'?++order+'. ':'• '})
   const align=['center','right'].includes(a.align)?a.align:'left'
   if(runs.length)out.push(write(runs,{
    alignment:align,fontSize:heading?(a.header===2?16:13):11,
    color:a.blockquote?muted:ink,strong:heading,headlineLevel:heading?2:undefined,
    margin:[a.blockquote||a.list?12:0,heading?7:0,0,heading?7:9]
   }))
   runs=[]
  })
 }
 if(runs.length)out.push(write(runs,{margin:[0,0,0,9]}))
 return out
}

// Split long screenshots at page-sized intervals instead of shrinking their
// entire height to one page. Images are normalized locally to strip metadata.
async function photoParts(blob,desiredWidth,maxHeight=540){
 const url=URL.createObjectURL(blob)
 const image=new Image(),c=document.createElement('canvas')
 try{
  image.src=url
  await image.decode()
  const w=image.naturalWidth,h=image.naturalHeight
  if(!w||!h)throw Error()
  const printed=Math.min(desiredWidth,Math.max(140,w*.8))
  const split=h/w*printed>maxHeight*1.35
  const span=split?Math.max(1,Math.floor(w*maxHeight/printed)):h
  const ctx=c.getContext('2d')
  const items=[]
  for(let y=0;y<h;y+=span){
   const length=Math.min(h-y,span)
   const scale=Math.min(1,printed*3/w,maxHeight*3/length)
   c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(length*scale))
   ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height)
   ctx.imageSmoothingQuality='high'
   ctx.drawImage(image,0,y,w,length,0,0,c.width,c.height)
   items.push({image:c.toDataURL('image/jpeg',.92),fit:[printed,maxHeight],alignment:'center'})
  }
  return items
 }catch{throw Error('图片处理失败，请重试')}
 finally{URL.revokeObjectURL(url);c.width=c.height=0}
}

export async function buildTopicPdf(data,{attachment,notify,check}){
 const t=data.topic,source=new URL('#'+t.eventNo,new URL('./',location.href)).href
 const publication=data.tips.filter(r=>r.state==='approved')
 const total=(t.cover?1:0)+(t.blocks||[]).reduce((n,b)=>n+(b.images?.length||0),0)+
   publication.reduce((n,x)=>n+x.attachments.filter(a=>['jpg','png'].includes(a.ext)).length,0)
 let loaded=0
 const content=[],used=new Set(['reader','heading'])
 notify('准备字体和图片…')
 const [engine,map]=await Promise.all([loadLibrary(),fontMap(),font('reader'),font('heading')])
 check()
 const write=typography(map,used)
 const section=title=>{
  content.push({stack:[line(ink),write(title,{strong:true,fontSize:16,margin:[0,9,0,0]})],margin:[0,14,0,10],headlineLevel:1,unbreakable:true})
 }
 const caption=title=>write(title,{fontSize:9,color:muted,alignment:'center',margin:[0,4,0,0]})
 async function photo(load,w,cap){
  check()
  notify('处理图片 '+(++loaded)+' / '+total)
  const parts=await photoParts(await load(),w,cap)
  check()
  return parts
 }
 async function group(photos,label,w=width,cap=540){
  const size=photos.length===2?(width-12)/2:w
  const groups=[]
  for(const load of photos)groups.push(await photo(load,size,cap))
  const count=Math.max(...groups.map(g=>g.length))
  for(let i=0;i<count;i++){
   const stack=[groups.length===1?groups[0][i]:{columns:groups.map(g=>g[i]||{text:''}),columnGap:12}]
   if(label&&i===count-1)stack.push(caption(label))
   content.push({stack,unbreakable:true,margin:[0,3,0,12]})
  }
 }
 const media=key=>()=>file(t.images[key])
 content.push(write(t.title,{fontSize:t.title.length>30?19:23,strong:true,lineHeight:1.12,margin:[0,2,0,6]}))
 content.push(write(t.day.replaceAll('-','.')+'    /    事件专题 '+t.eventNo,{fontSize:10,color:muted,margin:[0,0,0,12]}))
 if(t.cover)await group([media(t.cover)],t.coverCaption,width,300)
 if(t.blocks?.length){
  for(const b of t.blocks){
   if(b.type==='text')content.push(...articleText(b.ops,write))
   else if(b.type==='photos')await group(b.images.map(media),b.caption,b.narrow?width*.66:width)
  }
 }else content.push(write(t.story))
 if(t.request){section('发起人诉求');content.push(write(t.request))}
 if(safeLink(t.source))content.push(write([{text:'查看来源',link:t.source}],{fontSize:10,margin:[0,3,0,8]}))
 if(data.news.length){
  section('新闻追踪')
  for(const item of data.news.slice().sort((a,b)=>b.day.localeCompare(a.day))){
   content.push({stack:[
    write(item.day.replaceAll('-','.')+'    '+item.publisher,{fontSize:9,color:muted}),
    write([{text:item.title,link:item.url}],{fontSize:11,margin:[0,3,0,0]})
   ],unbreakable:true,margin:[0,0,0,item.summary?4:10]})
   if(item.summary)content.push(write(item.summary,{fontSize:10,margin:[0,0,0,9]}))
  }
 }
 if(publication.length){
  section('匿名投稿')
  for(const item of publication){
   content.push(write('匿名投稿    '+new Date(item.created).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}),
    {fontSize:9,color:muted,margin:[0,3,0,4],headlineLevel:2}))
   if(item.note)content.push(write(item.note,{margin:[0,0,0,9]}))
   for(const [i,info] of item.attachments.entries()){
    if(['jpg','png'].includes(info.ext))await group([()=>attachment(item.id,i)],'投稿附件 '+(i+1))
    else if(info.ext==='pdf')content.push(write([{text:'附件 '+(i+1)+'（PDF，请在专题中查看）',link:source}],{fontSize:10,margin:[0,0,0,8]}))
   }
  }
 }
 if(data.supporters.length){
  section('支持者（'+data.count+'人）')
  for(const row of data.supporters.slice(0,30)){
   const label=(row.priority?'置顶  /  ':'')+row.nick+(row.job?'    '+row.job:'')
   const parts=[write(label,{strong:true,fontSize:10,color:row.priority?red:ink})]
   if(row.message)parts.push(write(row.message,{fontSize:10.5,margin:[0,3,0,0]}))
   parts.push({...line(),margin:[0,8,0,7]})
   content.push({stack:parts,unbreakable:true})
  }
 }
 notify('排版中…')
 await Promise.all([...used].map(font))
 check()
 const doc={
  pageSize:'A4',pageMargins:[50,62,50,54],info:{title:t.title,author:'维权联盟'},
  defaultStyle:{font:'reader',fontSize:11,color:ink,lineHeight:1.23},
  header:()=>({margin:[50,23,50,0],stack:[
    {columns:[{text:'维权联盟',font:'heading',fontSize:12,color:red},{text:'RightsUnion',font:'reader',fontSize:10,alignment:'right'}]},
    {...line(),margin:[0,6,0,0]}
  ]}),
  footer:(index,count)=>({margin:[50,8,50,0],stack:[line(),{
   columns:[{text:source,link:source,width:'*'},{text:index+' / '+count,width:'auto'}],
   fontSize:9,color:muted,margin:[0,6,0,0]
  }]}),
  pageBreakBefore:(node,helpers)=>!!node.headlineLevel&&node.startPosition?.verticalRatio>.79&&
    !helpers.getFollowingNodesOnPage().some(n=>n.text||n.image||n.columns),
  content
 }
 return engine.createPdf(doc).getBlob()
}
