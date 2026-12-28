// Support notes and anonymous submissions use different visibility rules.
function intakeDialog(kind,title,body,submit){
 return `<dialog id="${kind}Dialog" class="intake" aria-labelledby="${kind}Title">
  <div class="dialogTitle"><h2 id="${kind}Title">${title}</h2>
  ${kind==='tip'?'<button type="button" class="codeLink" data-tip-access>凭修改码管理</button>':''}
  <button type="button" aria-label="关闭" data-close>${icon('close')}</button></div>
  ${form(kind,body,submit)}</dialog>`
}
function tipContentField(){
 return '<label>投稿内容<textarea name="note" rows="4" maxlength="3000" placeholder="有附件时可不填"></textarea></label>'
}
function intakeForms(){
 const opt='（可选填）'
 return intakeDialog('support','表达支持',`
  <p class="hint">昵称、职业和留言将在支持者名单中公开。</p>
  <div class="pair">${field('nick','昵称',32,true)}${field('job','职业'+opt,50)}</div>
  ${area('message','公开留言'+opt,500)}
  <fieldset class="restricted"><legend>${icon('lock')}仅专题管理员可见</legend>
  ${area('help','可提供的帮助'+opt,300)}
  <details><summary>联系方式（可选填）</summary>
   <div class="pair">${field('email','邮箱'+opt,200,false,'email')}${field('qq','QQ'+opt,32)}${field('wechat','微信'+opt,64)}${field('phone','手机号'+opt,40,false,'tel')}</div>
  </details></fieldset>`,'提交支持')+
 intakeDialog('tip','匿名投稿',`
  <fieldset class="scope"><legend>谁可以查看？</legend>
   <label><input name="audience" value="private" type="radio">仅专题管理员可见</label>
   <label><input name="audience" value="public" type="radio" checked>审核后公开</label>
  </fieldset>
  <p id="scopeNote" aria-live="polite" class="hint"></p>
  ${tipContentField()}
  ${fileFields()}`,'提交投稿')
}
function fileFields(edit=false){
 return `  <div class="fileTitle"><span>附件（选填）</span><span ${edit?'':'id="attachmentCount"'} data-count>0 / 10</span></div>
  <label class="fileTarget">${icon('upload')} 选择图片或 PDF<input name="file" multiple type="file" accept="image/jpeg,image/png,image/webp,application/pdf"></label>
  <p class="hint">最多 10 个文件。图片会自动压缩，PDF 每份不超过 2 MB。请遮住个人信息。</p>
  <ul class="pickedFiles" ${edit?'':'id="pickedFiles"'}></ul>`
}
function wireIntake(){
 for(const dialog of main.querySelectorAll('dialog.intake')){
  if(dialog.dataset.ready)continue
  dialog.dataset.ready='true'
  const f=dialog.querySelector('form')
  dialog.querySelector('[data-close]').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(f.dataset.busy)e.preventDefault()}
 }
 const f=el('tip')
 if(!f||f.transfer)return
 const refreshScope=()=>{
  const open=f.elements.audience.value==='public'
  el('scopeNote').textContent=open?'专题管理员审核通过后，正文和全部附件将向所有访客公开。':'正文和附件只发给本专题管理员。'
  f.querySelector('button.primary').textContent=open?'提交审核':'提交投稿'
 }
 f.querySelector('.scope').onchange=refreshScope
 refreshScope()
 wireAttachments(f)
}
function wireAttachments(f,original=[],auth=null){
 const input=f.elements.file,output=f.querySelector('output')
 const list=f.querySelector('.pickedFiles'),counter=f.querySelector('[data-count]')
 const selected=original.map((item,index)=>({...item,index}))
 const newNonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
 let nonce=newNonce()
 function paint(){
  list.innerHTML=selected.map(({file,key,index,ext,size},i)=>{
   const remove=`<button type="button" data-unpick="${i}" aria-label="移除附件 ${i+1}" ${f.dataset.busy?'disabled':''}>${icon('close')}</button>`
   if(file?file.type.startsWith('image/'):isTipImage(ext)){
    return `<li class="pickedPhoto">${photoTile(i)}${remove}</li>`
   }
   const name=file?'<span>'+escape(file.name)+'</span>':
    `<button type="button" class="oldFile" data-old="${index}">附件 ${index+1} · ${escape(ext.toUpperCase())}</button>`
   const bytes=file?.size||size
   const info=key?'已上传':bytes>=1048576?(bytes/1048576).toFixed(2)+' MB':bytes?Math.max(1,Math.round(bytes/1024))+' KB':''
   return `<li class="pickedDocument">${icon('clip')}${name}<small>${info}</small>${remove}</li>`
  }).join('')
  const target=id
  for(const button of list.querySelectorAll('.tipPhoto')){
   const item=selected[Number(button.dataset.index)]
   tipPhotos.bind(button,item,()=>item.file||readTipFile('ownAttachment',{...auth,id:target,index:item.index}))
  }
  counter.textContent=selected.length+' / 10'
 }
 paint()
 list.onclick=e=>{
  if(f.dataset.busy)return
  const remove=e.target.closest('[data-unpick]'),previous=e.target.closest('[data-old]')
  if(remove){selected.splice(Number(remove.dataset.unpick),1);output.textContent='';paint()}
  if(previous)openFile(previous,auth)
 }
 const pick=files=>{
  if(f.dataset.busy)return
  output.textContent=''
  if(selected.length+files.length>10){output.textContent='每次最多 10 个附件，请重新选择。';return}
  const keys=new Set(selected.filter(item=>item.file).map(({file})=>file.name+'|'+file.size+'|'+file.lastModified))
  for(const file of files){
   if(!file.size||!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)){
    output.textContent='请选择有效的 JPG、PNG、WebP 图片或 PDF 文件。';return
   }
   if(file.type==='application/pdf'&&file.size>attachmentLimit){output.textContent='单个 PDF 不能超过 2 MB。';return}
   const label=file.name+'|'+file.size+'|'+file.lastModified
   if(keys.has(label)){output.textContent='请勿重复选择同一文件。';return}
   keys.add(label)
  }
  selected.push(...files.map(file=>({file})))
  paint()
 }
 input.onchange=()=>{const files=Array.from(input.files);input.value='';pick(files)}
 imageTransfer(f.querySelector('.fileTarget'),pick)
 f.transfer=async (topic,values,rev)=>{
  if(!/[^\s\p{Cf}]/u.test(values.note)&&!selected.length)throw Error('请输入投稿内容或上传附件')
  const connected=()=>rev===revision&&f.isConnected
  const added=selected.filter(item=>item.file)
  if(added.some(item=>item.key&&Date.now()-item.at>23*3600000)){
   nonce=newNonce()
   for(const item of added)delete item.key
  }
  // Encode one photo at a time to keep memory bounded on mobile. The next
  // file can start while the previous upload is in flight.
  let problem
  const sending=[]
  const progress=()=>{
   if(!connected())return
   output.textContent='已上传 '+added.filter(i=>i.key).length+' / '+added.length
   for(const [index,item] of selected.entries()){
    if(item.key&&item.file?.type==='application/pdf'){
     const info=list.children[index]?.querySelector('small')
     if(info)info.textContent='已上传'
    }
   }
  }
  try{
   for(const item of added){
    if(item.key)continue
    if(sending.length===2)await sending.shift()
    if(problem||!connected())break
    progress()
    const data=item.file.type==='application/pdf'?await attachment(item.file,output):await preparePhoto(item.file)
    if(problem||!connected())break
    const task=api('tipUpload',{...auth,id:topic,nonce,ext:data.ext,file:data.file||data.data.split(',')[1]}).then(result=>{
     item.key=result.key
     item.at=Date.now()
     progress()
    }).catch(e=>{problem??=e})
    sending.push(task)
   }
  }finally{await Promise.all(sending)}
  if(!connected())return
  if(problem)throw problem
  const refs=added.map(item=>item.key)
  const repeat=refs.findIndex((key,i)=>refs.indexOf(key)!==i)
  if(repeat!==-1)throw Error('第 '+(repeat+1)+' 个附件与前面的内容相同，请移除重复文件。')
  output.textContent='提交中…'
  const data={id:topic,note:values.note,nonce,assets:refs}
  if(auth){
   const keep=selected.filter(item=>!item.file).map(item=>item.index)
   return api('reviseTip',{...data,...auth,keep})
  }
  return api('tip',{...data,audience:values.audience})
 }
}
function showIntake(kind){
 const dialog=el(kind+'Dialog')
 if(!dialog)return
 dialog.showModal()
 dialog.scrollTop=0
}
function sent(f,text){
 f.dataset.complete='yes'
 const p=document.createElement('p')
 p.textContent=text
 f.replaceChildren(p)
 const done=document.createElement('button')
 done.className='primary';done.type='button';done.textContent='完成'
 done.onclick=()=>f.closest('dialog').close()
 f.append(done)
 f.closest('dialog').scrollTop=0
}
function tipFiles(t,open){
 const photos=[],documents=[]
 for(const [index,a] of (t.attachments||[]).entries()){
  if(isTipImage(a.ext))photos.push(photoTile(index))
  else if(a.ext==='pdf')documents.push(`<button type="button" class="fileLink" data-file="${escape(t.id)}" data-index="${index}" data-mode-file="${open?'public':'private'}">
   ${icon('clip')}附件 ${index+1} · PDF${a.size?' · '+Math.max(1,Math.round(a.size/1024))+' KB':''}</button>`)
 }
 const gallery=photos.length?`<div class="tipGallery" data-row="${escape(t.id)}" data-photos="${photos.length}">${photos.join('')}</div>`:''
 return gallery+(documents.length?'<div class="fileLinks">'+documents.join('')+'</div>':'')
}
async function openFile(b,auth=null){
 const rev=revision,original=b.innerHTML
 const index=Number(auth?b.dataset.old:b.dataset.index)
 b.disabled=true;b.textContent='获取附件…'
 try{
  const file=await readTipFile(auth?'ownAttachment':b.dataset.modeFile==='public'?'publicAttachment':'download',
   auth?{...auth,id,index}:{id,row:b.dataset.file,index})
  if(rev!==revision||!b.isConnected)return
  if(file.type!=='application/pdf')throw Error('附件已变化，请刷新后重试')
  download(file.slice(0,file.size,'application/octet-stream'),'附件-'+(index+1)+'.pdf')
 }catch(e){if(rev===revision)alert(e.message)}
 finally{b.disabled=false;b.innerHTML=original}
}
const tipStates={pending:'待审核',approved:'已公开',private:'仅管理员可见',rejected:'已驳回',withdrawn:'已撤下'}
const stamp=date=>new Date(date).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
function tipRow(t,open){
 const moderation=(state,title,cls='plain')=>`<button type="button" class="${cls}" data-review-tip="${t.id}" data-version="${escape(t.version)}" data-state="${state}">${title}</button>`
 const controls=t.state==='pending'?moderation('rejected','驳回')+moderation('approved','通过并公开','primary'):
   t.state==='approved'?moderation('withdrawn','撤下'):''
 return `<div class="entry contribution">
  <div class="byline"><b>匿名投稿</b>${open?'':'<span class="badge '+t.state+'">'+tipStates[t.state]+'</span>'}<time>${stamp(t.created)}</time>
   ${t.updated?'<small>已编辑</small>':''}${open&&t.editable?tipMenu(t):''}</div>
  ${t.note?'<p class="prose">'+escape(t.note)+'</p>':''}
  ${tipFiles(t,open)}
  ${open?'':'<div class="rowActions">'+removeRow('tip',t)+controls+'</div>'}
 </div>`
}
