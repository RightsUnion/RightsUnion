// Keep the image data off the listing API and out of sessionStorage. We only
// request the bytes when the reader approaches the image on the page.
function isTipImage(ext){return ['jpg','png','webp'].includes(ext)}
function photoTile(index){
 return `<button type="button" class="tipPhoto" data-index="${index}" aria-label="查看投稿图片 ${index+1}" aria-busy="true">
  <img hidden decoding="async" alt="投稿图片 ${index+1}"><span hidden>加载失败，点此重试</span></button>`
}

const tipPhotos=(()=>{
 const sources=new WeakMap(),waiting=new Set()
 let loaded=new WeakMap()
 let busy=0
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const e of entries){
   if(e.isIntersecting)waiting.add(e.target)
   else waiting.delete(e.target)
  }
  pump()
 },{rootMargin:'280px 0px'}):null

 async function load(button){
  const info=sources.get(button)
  if(!info||!button.isConnected)throw Error('图片已移除')
  const {item,read}=info
  let result=loaded.get(item)
  if(!result){
   result=Promise.resolve().then(read)
   loaded.set(item,result)
   result.catch(()=>{if(loaded.get(item)===result)loaded.delete(item)})
  }
  return result
 }
 async function paint(button){
  if(!button.isConnected||button.dataset.loaded)return
  const img=button.querySelector('img'),hint=button.querySelector('span')
  button.setAttribute('aria-busy','true')
  hint.hidden=true
  let url
  try{
   const file=await load(button)
   if(!button.isConnected)return
   img.src=url=URL.createObjectURL(file)
   await img.decode()
   if(!button.isConnected)return
   img.hidden=false
   button.dataset.loaded='yes'
  }catch{
   const info=sources.get(button)
   if(info)loaded.delete(info.item)
   img.hidden=true
   hint.hidden=false
  }finally{
   if(url)URL.revokeObjectURL(url)
   button.setAttribute('aria-busy','false')
  }
 }
 function pump(){
  while(busy<3&&waiting.size){
   const b=waiting.values().next().value
   waiting.delete(b)
   observer?.unobserve(b)
   if(!b.isConnected)continue
   busy++
   paint(b).finally(()=>{busy--;pump()})
  }
 }
 function bind(b,item,read){
  sources.set(b,{item,read})
  if(observer)observer.observe(b)
  else{waiting.add(b);pump()}
 }
 // Unobserve tiles whose form, filter or route was replaced before it scrolled into view.
 new MutationObserver(changes=>{
  for(const change of changes)for(const node of change.removedNodes){
   if(node.nodeType!==1||node.isConnected)continue
   const tiles=node.matches('.tipPhoto')?[node]:node.querySelectorAll('.tipPhoto')
   for(const b of tiles){waiting.delete(b);observer?.unobserve(b);sources.delete(b)}
  }
 }).observe(document.getElementById('main'),{childList:true,subtree:true})
 document.addEventListener('click',event=>{
  const button=event.target.closest('.tipPhoto')
  if(!button)return
  if(!button.dataset.loaded){if(button.getAttribute('aria-busy')!=='true')paint(button);return}
  const cells=Array.from(button.closest('.tipGallery,.pickedFiles').querySelectorAll('.tipPhoto'))
  showPhotoGallery(cells,cells.indexOf(button),load)
 })
 function reset(){
  observer?.disconnect()
  waiting.clear()
  loaded=new WeakMap()
 }
 return {bind,reset}
})()

function bindTipGallery(root,rows,open){
 const byId=new Map(rows.map(t=>[t.id,t]))
 const target=id
 for(const button of root.querySelectorAll('.tipPhoto')){
  const row=button.closest('.tipGallery').dataset.row
  const index=Number(button.dataset.index)
  const item=byId.get(row)?.attachments[index]
  if(item)tipPhotos.bind(button,item,()=>readTipFile(open?'publicAttachment':'download',{id:target,row,index}))
 }
}
async function readTipFile(action,params){
 const {content,ext}=await api(action,params)
 const type={jpg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf'}[ext]
 if(!type)throw Error('无法识别附件')
 const bytes=Uint8Array.from(atob(content),c=>c.charCodeAt(0))
 return new Blob([bytes],{type})
}
