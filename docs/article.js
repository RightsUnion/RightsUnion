// Read-only pages render the supported Quill Delta subset, never submitted HTML.
function richText(ops){
 let line='',html='',list=''
 const endList=()=>{if(list)html+='</'+list+'>';list=''}
 for(const op of ops){
  const a=op.attributes||{}
  const parts=op.insert.split('\n')
  for(let i=0;i<parts.length;i++){
   if(parts[i]){
    let span=escape(parts[i])
    for(const [key,tag] of [['bold','strong'],['italic','em'],['underline','u'],['strike','s']])
     if(a[key])span='<'+tag+'>'+span+'</'+tag+'>'
    if(/^https?:\/\//i.test(a.link||''))span='<a href="'+escape(a.link)+'" target="_blank" rel="noopener noreferrer">'+span+'</a>'
    line+=span
   }
   if(i===parts.length-1)break
   const target=a.list==='bullet'?'ul':a.list==='ordered'?'ol':''
   if(list!==target){endList();if(target){list=target;html+='<'+list+'>'}}
   const tag=list?'li':a.header===2?'h2':a.header===3?'h3':a.blockquote?'blockquote':'p'
   const align=['center','right'].includes(a.align)?' class="align-'+a.align+'"':''
   html+='<'+tag+align+'>'+(line||'<br>')+'</'+tag+'>'
   line=''
  }
 }
 endList()
 return html+(line?'<p>'+line+'</p>':'')
}
// Object keys are content-addressed. Reuse a still-valid URL only when the
// current response also grants access to that same image.
const recentImages=new Map()
function photoSource(t,key){
 const url=t.images?.[key]
 if(!url||!url.startsWith('https://'))return url
 const cached=recentImages.get(key)
 if(cached&&cached.until>Date.now()){cached.latest=url;return cached.url}
 if(recentImages.size>=120)recentImages.delete(recentImages.keys().next().value)
 recentImages.set(key,{url,latest:url,until:Date.now()+30*60*1000})
 return url
}
// Keep short clauses together where a narrow column forces a title to wrap.
function headline(title){
 const parts=title.match(/[^，、？！：；。]+[，、？！：；。]*|[，、？！：；。]+/gu)||[]
 if(parts.length<2)return escape(title)
 return parts.map(part=>'<span class="titlePart">'+escape(part)+'</span>').join('')
}
function coverView(t,featured=false){
 const src=photoSource(t,t.cover)
 if(!src)return ''
 const preview=typeof t.preview==='string'&&/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(t.preview)
   ?` style="background-image:url(data:image/jpeg;base64,${t.preview})"`:''
 return `<img class="topicCover" data-photo="${escape(t.cover)}" src="${escape(src)}" alt=""${preview} ${featured?'fetchpriority="high"':'loading="lazy"'} decoding="async" referrerpolicy="no-referrer">`
}
// Network interruptions should not leave a broken cover on every return visit.
document.addEventListener('error',e=>{
 const img=e.target
 if(!img.matches?.('img[data-photo]')||!img.src.startsWith('https://'))return
 const count=Number(img.dataset.retry||0)
 const cached=recentImages.get(img.dataset.photo)
 const original=img.src
 const preview=img.style.backgroundImage.match(/data:image\/jpeg;base64,[A-Za-z0-9+/=]+/)
 if(preview)img.src=preview[0]
 if(count>=2){
  recentImages.delete(img.dataset.photo)
  if(preview)return
  if(!img.closest('a')){
   img.alt='图片加载失败，点此重试'
   img.classList.add('failedImage')
  }else img.alt='图片暂时无法显示'
  return
 }
 img.dataset.retry=String(count+1)
 setTimeout(()=>{
  if(!img.isConnected)return
  if(cached?.latest)cached.url=cached.latest
  img.src=cached?.latest||original
 },count?1700:400)
},true)
document.addEventListener('click',e=>{
 const image=e.target.closest('img.failedImage')
 if(!image)return
 e.stopImmediatePropagation()
 image.classList.remove('failedImage')
 image.dataset.retry='0'
 image.src=image.src
},true)
async function reviewPreview(image,key=image?.dataset.photo){
 if(!image?.src||!key)return {}
 // Generate the small rendition at publication from the current cover.
 const canvas=document.createElement('canvas')
 try{
  const source=new Image()
  source.crossOrigin='anonymous'
  source.referrerPolicy='no-referrer'
  source.src=image.src
  let timer
  try{
   await Promise.race([source.decode(),new Promise((_,reject)=>{timer=setTimeout(reject,5000)})])
  }finally{clearTimeout(timer)}
  const width=Math.min(source.naturalWidth,source.naturalHeight*16/9)
  const height=width*9/16
  canvas.width=448;canvas.height=252
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#fcfbf8'
  ctx.fillRect(0,0,448,252)
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(source,(source.naturalWidth-width)/2,(source.naturalHeight-height)/2,width,height,0,0,448,252)
  for(const quality of [.72,.6,.49,.38]){
   const preview=canvas.toDataURL('image/jpeg',quality).split(',')[1]
   if(preview.length<=24576)return {cover:key,preview}
  }
 }catch{
  // Original cover remains available when a preview cannot be produced.
 }finally{canvas.width=canvas.height=0}
 return {}
}
function coverCredit(t){
 return t.cover&&t.coverCaption?'<div class="credit">'+escape(t.coverCaption)+'</div>':''
}
function articleView(t){
 const blocks=t.blocks||[]
 const body=blocks.length?blocks.map(b=>{
  if(b.type==='text')return richText(b.ops)
  const images=b.images.map((key,i)=>{
   const label=(b.caption||'专题配图')+(b.images.length>1?' · '+(i+1):'')
   return `<button type="button" class="zoomPhoto" aria-label="放大查看：${escape(label)}"><img data-photo="${escape(key)}" src="${escape(photoSource(t,key))}" alt="${escape(label)}" referrerpolicy="no-referrer" loading="lazy"></button>`
  }).join('')
  return `<figure class="${b.narrow?'narrow':''}"><div class="photos">${images}</div>${b.caption?'<figcaption>'+escape(b.caption)+'</figcaption>':''}</figure>`
 }).join(''):'<p class="prose">'+escape(t.story)+'</p>'
 return `<article class="article">${body}${t.request?'<section class="request"><h2>发起人诉求</h2><p class="prose">'+escape(t.request)+'</p></section>':''}${t.source?ext(t.source,'查看来源'):''}</article>`
}
function popup(content,label){
 const dialog=document.createElement('dialog')
 dialog.className='reader'
 dialog.setAttribute('aria-label',label)
 dialog.innerHTML='<div class="readerHead"><b>'+label+'</b><button type="button" aria-label="关闭">关闭 ×</button></div>'+content
 document.body.append(dialog)
 dialog.querySelector('.readerHead button').onclick=()=>dialog.close()
 dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
 dialog.onclose=()=>dialog.remove()
 dialog.showModal()
 return dialog
}
document.addEventListener('click',event=>{
 const zoom=event.target.closest('.zoomPhoto')
 if(!zoom)return
 const photos=Array.from(zoom.closest('.article').querySelectorAll('.zoomPhoto img'))
 showPhotoGallery(photos,photos.indexOf(zoom.querySelector('img')))
})
function showPhotoGallery(photos,position,read=null){
 const dialog=popup(`<div class="lightbox"><button type="button" aria-label="缩放图片"><img alt="" referrerpolicy="no-referrer"></button>
  <p class="galleryError" role="status" hidden></p></div>
  <div class="photoNav"><button type="button" data-prev>上一张</button><span aria-live="polite"></span>
  <button type="button" data-next>下一张</button>${read?'<button type="button" data-get>下载图片</button>':''}</div>`,read?'投稿图片':'查看图片')
 const stage=dialog.querySelector('.lightbox'),target=stage.querySelector('img')
 const error=stage.querySelector('p'),save=dialog.querySelector('[data-get]')
 const prev=dialog.querySelector('[data-prev]'),next=dialog.querySelector('[data-next]')
 let seq=0,objectURL='',file=null
 const clear=()=>{
  if(objectURL)URL.revokeObjectURL(objectURL)
  objectURL='';file=null
 }
 dialog.addEventListener('close',()=>{seq++;clear()},{once:true})
 async function paint(i){
  const current=++seq
  position=i
  clear()
  const src=photos[i]
  stage.classList.remove('enlarged')
  prev.disabled=i===0
  next.disabled=i===photos.length-1
  prev.hidden=next.hidden=photos.length===1
  dialog.querySelector('.photoNav span').textContent=photos.length>1?(i+1)+' / '+photos.length:''
  dialog.querySelector('.photoNav').hidden=!read&&photos.length===1
  if(!read){
   target.src=src.src
   target.alt=src.alt
   return
  }
  target.hidden=true;save.disabled=true;error.hidden=false;error.textContent='正在加载图片…'
  try{
   const blob=await read(src)
   if(current!==seq||!dialog.open)return
   objectURL=URL.createObjectURL(blob)
   target.alt='投稿图片 '+(i+1)
   target.src=objectURL
   await target.decode()
   if(current!==seq||!dialog.open)return
   file=blob
   error.hidden=true;target.hidden=false;save.disabled=false
  }catch{if(current===seq)error.textContent='图片暂时无法加载，请关闭后重试。'}
 }
 paint(position)
 prev.onclick=()=>paint(position-1)
 next.onclick=()=>paint(position+1)
 if(save)save.onclick=()=>{
  if(file)download(file,'投稿图片-'+(position+1)+'.'+(file.type==='image/jpeg'?'jpg':file.type.split('/')[1]))
 }
 dialog.onkeydown=e=>{
  if(e.key==='ArrowLeft'&&!prev.disabled)prev.click()
  if(e.key==='ArrowRight'&&!next.disabled)next.click()
 }
 stage.querySelector('button').onclick=e=>{
  const rect=target.getBoundingClientRect()
  const x=e.detail?(e.clientX-rect.left)/rect.width:.5
  const y=e.detail?(e.clientY-rect.top)/rect.height:.5
  if(stage.classList.toggle('enlarged')){
   stage.scrollLeft=target.clientWidth*x-stage.clientWidth/2
   stage.scrollTop=target.clientHeight*y-stage.clientHeight/2
  }
 }
}
let quillLoading
function loadEditor(){
 if(!quillLoading){
  function include(type,url){
   return new Promise((resolve,reject)=>{
    const node=document.createElement(type)
    node.onload=resolve
    node.onerror=()=>{node.remove();reject(Error('编辑器加载失败，请重试'))}
    if(type==='script')node.src=url
    else{node.rel='stylesheet';node.href=url}
    document.head.insertBefore(node,document.querySelector('link[rel=stylesheet]'))
   })
  }
  quillLoading=Promise.all([
   document.querySelector('link[href$="quill.snow.css"]')||include('link','./vendor/quill/quill.snow.css'),
   window.Quill||include('script','./vendor/quill/quill.js')
  ]).catch(e=>{quillLoading=null;throw e})
 }
 return quillLoading
}
const acceptImages='image/jpeg,image/png,image/webp'
async function preparePhoto(original,isCover=false){
 if(!acceptImages.split(',').includes(original.type))throw Error('请选择 JPG、PNG 或 WebP 图片')
 const blob=await compressImage(original,isCover)
 const data=await new Promise((ok,no)=>{
  const reader=new FileReader()
  reader.onload=()=>ok(reader.result)
  reader.onerror=()=>no(Error('读取图片失败'))
  reader.readAsDataURL(blob)
 })
 return {data,ext:blob.type==='image/png'?'png':'jpg'}
}
function imageTransfer(node,handler){
 function receive(event){
  const data=event.clipboardData||event.dataTransfer
  if(!data?.files?.length)return
  event.preventDefault()
  event.stopImmediatePropagation()
  node.classList.remove('over')
  handler(Array.from(data.files))
 }
 node.addEventListener('paste',receive,true)
 node.addEventListener('drop',receive,true)
 node.addEventListener('dragover',event=>{
  if(!Array.from(event.dataTransfer.types).includes('Files'))return
  event.preventDefault()
  node.classList.add('over')
 })
 node.addEventListener('dragleave',()=>node.classList.remove('over'))
}
function photoPicker(initial,images,isCover=false){
 const box=document.createElement('div')
 box.className='photoPicker'+(isCover?' coverPicker':'')
 box.innerHTML=`<label><input type="file" accept="${acceptImages}" aria-label="${isCover?'选择封面':'选择配图'}"><span></span><img hidden alt=""></label><button type="button" hidden>移除</button><small role="status"></small>`
 const input=box.querySelector('input'),img=box.querySelector('img'),remove=box.querySelector('button'),status=box.querySelector('small')
 let value=initial||'',file=null
 function paint(){
  img.hidden=remove.hidden=!value
  if(value)img.src=images[value]
  else img.removeAttribute('src')
  box.querySelector('span').innerHTML=value?'更换图片':icon('upload')+(isCover?'上传封面 · 建议 16:9':'选择图片')
 }
 function replace(prepared){
  if(value.startsWith('local-'))delete images[value]
  value='';file=null
  if(prepared){
   value='local-'+crypto.randomUUID()
   images[value]=prepared.data
   file={ext:prepared.ext,file:prepared.data.split(',')[1]}
  }
  status.textContent=''
  paint()
  box.dispatchEvent(new Event('input',{bubbles:true}))
 }
 paint()
 remove.onclick=()=>replace(null)
 const select=async files=>{
  if(!files.length||input.disabled)return
  if(files.length>1){status.textContent='每个位置只能选择一张图片';return}
  input.disabled=true;remove.disabled=true;status.textContent='正在处理…'
  try{replace(await preparePhoto(files[0],isCover))}
  catch(error){status.textContent=error.message}
  finally{input.disabled=false;remove.disabled=false}
 }
 input.onchange=()=>{
  const files=Array.from(input.files)
  input.value=''
  select(files)
 }
 imageTransfer(box,select)
 box.replacePhoto=replace
 box.read=()=>{
  if(input.disabled)throw Error('请等图片处理完成')
  return value
 }
 box.upload=async()=>{
  if(!file)return
  const {key,src}=await api('uploadMedia',file)
  images[key]=src
  delete images[value]
  value=key;file=null
 }
 return box
}
const editButton=(text,cmd,title=text)=>`<button type="button" data-command="${cmd}" title="${title}" aria-label="${title}">${text}</button>`
function toolbar(){
 return `<div class="formatBar">
 <button type="button" class="ql-header" value="2" title="大标题">H2</button>
 <button type="button" class="ql-header" value="3" title="小标题">H3</button>
 ${['bold','italic','underline','strike','blockquote','link'].map((f,i)=>'<button type="button" class="ql-'+f+'" title="'+['加粗','斜体','下划线','删除线','引用','插入链接'][i]+'"></button>').join('')}
 <button type="button" class="ql-list" value="ordered" title="编号列表"></button>
 <button type="button" class="ql-list" value="bullet" title="项目列表"></button>
 <button type="button" class="ql-align" value="" title="左对齐"></button>
 <button type="button" class="ql-align" value="center" title="居中"></button>
 <button type="button" class="ql-align" value="right" title="右对齐"></button>
 <button type="button" class="ql-clean" title="清除格式"></button></div>`
}
async function compose(t={},version='',state='pending'){
 const edit=!!t.id
 const live=edit&&state==='approved'
 main.innerHTML=(edit?'<a class="back" href="#manage/'+t.id+'">← 专题管理</a>':back)+'<h1>'+(edit?'编辑专题':'发起专题')+'</h1>'+form('compose',`
  <div class="writeArea">
  ${field('title','专题标题',80,true,'text',t.title)}
  <div class="sectionLabel">专题封面</div><div id="cover"></div>
  <div id="coverCredit" hidden>${field('coverCaption','封面说明或来源（选填）',120,false,'text',t.coverCaption)}</div>
  <div class="sectionLabel">正文 <em>*</em></div>
  <div id="blocks"></div>
  <div class="insertBar">${editButton('＋ 文字','text')}${editButton('＋ 单图','single')}${editButton('＋ 双图','pair')}</div>
  </div>
  <aside class="settings">
  <h2>发布设置</h2>
  ${field('day','事件日期',10,true,'date',t.day)}
  ${field('source','来源链接（选填）',1500,false,'url',t.source)}
  ${area('request','诉求（选填）',1200)}
  <p>${live?'修改将立即公开。':'审核通过后公开，请先隐去个人信息。'}</p>
  <div class="publish">${editButton('预览','preview')}${button(live?'发布修改':'提交审核','type="submit" disabled')}</div>
  </aside>
  `,null)
 const f=el('compose')
 f.elements.request.value=t.request||''
 let inserting=false
 const changed=()=>{f.dataset.dirty='yes'}
 f.addEventListener('input',e=>{if(e.target.type!=='file')changed()})
 const blocks=el('blocks'),images={...t.images},cover=photoPicker(t.cover,images,true)
 el('cover').append(cover)
 const credit=el('coverCredit')
 f.querySelector('.settings').append(f.querySelector('output'))
 credit.hidden=!t.cover
 cover.addEventListener('input',e=>{
  if(e.target!==cover)return
  credit.hidden=cover.querySelector('img').hidden
  f.elements.coverCaption.value=''
 })
 await loadEditor()
 if(!f.isConnected)return
 async function splitForImages(block,cursor,files){
  if(!files.length||inserting)return
  const q=block.quill
  const before=q.getContents()
  const index=Math.min(cursor,q.getLength()-1)
  const info=block.querySelector('.pieceStatus')
  if(files.length+blocks.querySelectorAll('.photoPicker').length>16){info.textContent='正文最多 16 张图片';return}
  inserting=true
  info.textContent='正在处理图片…'
  try{
   const pictures=[]
   for(const file of files)pictures.push(await preparePhoto(file))
   if(!block.isConnected)return
   // Do not truncate edits made while a large image was being decoded.
   if(before.diff(q.getContents()).length())throw Error('文字已变更，请重新选择插入位置')
   const end=q.getLength()-1
   let last=block
   for(const prepared of pictures){
    const photo=insert('single',{},last)
    if(index===0&&end)block.before(photo)
    else last=photo
    photo.querySelector('.photoPicker').replacePhoto(prepared)
   }
   if(index>0&&index<end){
    let pos=index
    if(q.getText(index,1)==='\n')pos++
    const tail=q.getContents(pos)
    const head=q.getContents(0,index)
    if(q.getText(index-1,1)!=='\n'){
     const [line,offset]=q.getLine(index)
     const ending=q.getContents(index-offset+line.length()-1,1)
     q.setContents(head.concat(ending))
    }else q.setContents(head)
    q.history.clear()
    if(tail.length())insert('text',{ops:tail.ops},last)
   }
   info.textContent=''
   const focus=index===0&&end?block.previousElementSibling:last
   focus.scrollIntoView({block:'center'})
  }catch(err){info.textContent=err.message}
  finally{inserting=false}
 }
 function insert(type,initial={},after=null){
  const block=document.createElement('section')
  const isText=type==='text',pair=type==='pair'
  block.className='piece'
  block.innerHTML=`<div class="pieceHead"><span>${isText?'文字':pair?'双图':'单图'}</span>
  ${isText?editButton('插图','inline','在光标处插入图片'):''}${editButton('↑','up','上移')}${editButton('↓','down','下移')}${editButton('移除','delete','移除区块')}</div>`
  if(after)after.after(block);else blocks.append(block)
  if(isText){
   block.insertAdjacentHTML('beforeend',toolbar()+'<div class="writing"></div><small class="pieceStatus" role="status"></small>')
   const q=new Quill(block.querySelector('.writing'),{theme:'snow',bounds:f,placeholder:'写下事件经过…',
     formats:['header','bold','italic','underline','strike','blockquote','list','align','link'],
     modules:{toolbar:block.querySelector('.formatBar'),uploader:false}})
   if(initial.ops)q.setContents(initial.ops)
   q.history.clear()
   q.on('text-change',changed)
   imageTransfer(q.root,files=>splitForImages(block,q.getSelection()?.index??block.cursor??q.getLength()-1,files))
   block.read=()=>({type:'text',ops:q.getContents().ops})
   block.quill=q
   q.root.setAttribute('aria-label','正文')
   q.root.setAttribute('role','textbox')
   q.root.setAttribute('aria-multiline','true')
   for(const tool of block.querySelectorAll('.ql-toolbar button'))tool.setAttribute('aria-label',tool.title)
   q.on('selection-change',(range,old)=>{if(range||old)block.cursor=(range||old).index})
   block.querySelector('[data-command=inline]').onpointerdown=e=>e.preventDefault()
  }else{
   const group=document.createElement('div');group.className='photos'
   for(let n=0;n<(pair?2:1);n++)group.append(photoPicker(initial.images?.[n],images))
   block.append(group)
   block.insertAdjacentHTML('beforeend',`<input type="text" aria-label="图片说明" class="caption" maxlength="180" placeholder="图片说明或来源（选填）" value="${escape(initial.caption)}">${pair?'':'<label class="narrowChoice"><input type="checkbox" '+(initial.narrow?'checked':'')+'>窄幅居中</label>'}`)
   block.read=()=>{
    const keys=Array.from(group.children,p=>p.read())
    if(keys.some(k=>!k))throw Error('请补全图片或移除空的图片区块')
    return {type:'photos',images:keys,caption:block.querySelector('.caption').value.trim(),narrow:!!block.querySelector('[type=checkbox]')?.checked}
   }
  }
  return block
 }
 if(t.blocks?.length)for(const item of t.blocks)insert(item.type==='text'?'text':item.images.length===2?'pair':'single',item)
 else insert('text',t.story?{ops:[{insert:t.story+'\n'}]}:{})
 const read=()=>{
  if(inserting)throw Error('请等图片处理完成')
  const values=Array.from(blocks.children,node=>node.read()).filter(b=>b.type!=='text'||b.ops.some(op=>op.insert.trim()))
  const prose=values.filter(b=>b.type==='text').flatMap(b=>b.ops).map(o=>o.insert).join('').trim()
  if(!prose||prose.length>30000)throw Error('请填写正文，最多 3 万字')
  if(values.flatMap(b=>b.images||[]).length>16)throw Error('正文最多 16 张图片')
  if(values.length>40)throw Error('正文最多 40 个区块')
  const data={...Object.fromEntries(new FormData(f)),cover:cover.read(),blocks:values}
  if(!data.cover)data.coverCaption=''
  if(data.source&&!/^https?:\/\//i.test(data.source))throw Error('来源链接请使用 HTTP 或 HTTPS')
  if(edit)Object.assign(data,{id:t.id,version})
  if(JSON.stringify(data).length>175000)throw Error('内容格式过多，请精简排版')
  return data
 }
 const status=f.querySelector('output')
 // Enter in a caption or text field must never publish an unfinished draft.
 f.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&e.target.matches('input:not([type=file]):not([type=checkbox]):not([type=date])'))e.preventDefault()
 })
 f.onclick=e=>{
  const clicked=e.target.closest('[data-command]')
  if(!clicked)return
  const action=clicked.dataset.command,block=clicked.closest('.piece')
  status.textContent=''
  try{
   if(action==='preview'){
    if(!f.reportValidity())return
    const draft={...read(),images}
    popup('<section class="detail"><div class="headline">'+heading(draft)+eventDate(draft)+'</div>'+coverView(draft,true)+coverCredit(draft)+articleView(draft)+'</section>','专题预览')
   }else if(action==='inline'){
    const q=block.quill
    const index=q.getSelection()?.index??block.cursor??q.getLength()-1
    const chooser=document.createElement('input')
    chooser.type='file';chooser.accept=acceptImages;chooser.multiple=true
    chooser.onchange=()=>splitForImages(block,index,Array.from(chooser.files))
    chooser.click()
   }else if(action==='up'||action==='down'){
    const sibling=action==='up'?block.previousElementSibling:block.nextElementSibling
    if(!sibling)return
    if(action==='up')sibling.before(block);else sibling.after(block)
    block.scrollIntoView({block:'nearest'})
    changed()
   }else if(action==='delete'){
    if(confirm('移除这个区块？')){
     block.remove()
     if(!blocks.children.length)insert('text')
     changed()
    }
   }else{
    if(blocks.children.length>=40)throw Error('正文最多 40 个区块')
    const added=insert(action)
    changed()
    added.scrollIntoView({block:'center'});added.quill?.focus()
   }
  }catch(error){status.textContent=error.message}
 }
 f.publish=async()=>{
  read()
  f.inert=true
  try{
   const pickers=[...f.querySelectorAll('.photoPicker')]
   const uploads=pickers.filter(picker=>picker.read().startsWith('local-'))
   for(const [i,picker] of uploads.entries()){
    if(!f.isConnected)throw Error('已离开编辑页')
    status.textContent='正在上传图片 '+(i+1)+' / '+uploads.length
    await picker.upload()
   }
   if(!f.isConnected)throw Error('已离开编辑页')
   status.textContent=live?'正在发布…':'正在提交…'
   const payload=read()
   if(live&&payload.cover&&(payload.cover!==t.cover||!t.preview)){
    Object.assign(payload,await reviewPreview(cover.querySelector('img'),payload.cover))
   }
   if(!f.isConnected)throw Error('已离开编辑页')
   const result=await api(edit?'revise':'apply',payload)
   delete f.dataset.dirty
   return result
  }finally{f.inert=false}
 }
 f.querySelector('button[type=submit]').disabled=false
}
