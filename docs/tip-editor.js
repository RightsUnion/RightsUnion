// Keep pasted receipts compatible with a plain code, including if a browser
// removes line breaks before an autofill or input event.
const receiptTitle=()=>currentView.topic.title.replace(/[\r\n]+/g,' ').trim()
function codeFromReceipt(raw){
 const parts=raw.trim().split(/[\r\n]+/)
 const last=parts[parts.length-1].trim()
 if(parts.length>1)return last
 if(last.replace(/[\s-]/g,'').length===28)return last
 const title=receiptTitle()
 return last.startsWith(title)&&last.length>title.length?last.slice(title.length).trim():last
}

// Only the receipt dialog holds the new code. It is never stored with a cached topic.
function tipReceipt(f,result){
 const dialog=f.closest('dialog')
 const note=result.state==='private'?'已提交，仅专题管理员可见。':'已提交，专题管理员审核通过后会公开。'
 if(!result.editCode){sent(f,note);return}
 dialog.querySelector('h2').textContent='投稿已提交'
 dialog.querySelector('[data-tip-access]').hidden=true
 f.dataset.complete='yes'
 f.innerHTML=`<div class="receiptCode">
   <h3>修改码</h3><code tabindex="0" dir="ltr"></code>
   <p class="hint">请保存修改码，关闭后无法找回。凭码可编辑或删除这条投稿。</p>
  </div>
  <div class="receiptActions">
   <button type="button" class="primary" data-copy-code>${icon('copy')}复制修改码</button>
   <button type="button" class="plain" data-done>完成</button>
  </div><output role="status"></output>
  <p class="hint">${note}以后可在「匿名投稿」中点「凭修改码管理」。</p>`
 const code=f.querySelector('code'),copy=f.querySelector('[data-copy-code]')
 const title=receiptTitle()
 code.textContent=result.editCode
 copy.onclick=async()=>{
  const output=f.querySelector('output')
  const text=title+'\n'+code.textContent
  try{
   await navigator.clipboard.writeText(text)
   if(!dialog.open)return
   copy.innerHTML=icon('check')+'已复制'
   f.querySelector('.copyFallback')?.remove()
   output.textContent=''
  }catch{
   if(!dialog.open)return
   const manual=f.querySelector('.copyFallback')||document.createElement('textarea')
   manual.className='copyFallback'
   manual.readOnly=true
   manual.setAttribute('aria-label','专题标题和修改码')
   manual.value=text
   output.before(manual)
   manual.focus()
   manual.select()
   output.textContent='请手动复制选中的专题标题和修改码。'
  }
 }
 f.querySelector('[data-done]').onclick=()=>dialog.close()
 dialog.scrollTop=0
 copy.focus({preventScroll:true})
 dialog.addEventListener('close',()=>{code.textContent=''},{once:true})
}

function tipMenu(t){
 return `<details class="tipMenu">
  <summary aria-label="投稿操作" title="投稿操作">${icon('dots')}</summary>
  <div><button type="button" data-tip-action="edit" data-row="${escape(t.id)}">${icon('pen')}编辑</button>
   <button type="button" data-tip-action="delete" data-row="${escape(t.id)}">${icon('trash')}删除</button></div>
 </details>`
}
function closeTipMenus(except){
 for(const menu of document.querySelectorAll('.tipMenu[open]'))if(menu!==except)menu.open=false
}
document.addEventListener('click',event=>{
 const action=event.target.closest('[data-tip-action]')
 closeTipMenus(action?null:event.target.closest('.tipMenu'))
 if(action)openTipEditor(action.dataset.tipAction,action.dataset.row)
 if(event.target.closest('[data-tip-access]')){
  el('tipDialog').close()
  openTipEditor()
 }
})
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return
 const menu=document.querySelector('.tipMenu[open]')
 if(menu){menu.open=false;menu.querySelector('summary').focus()}
})
document.addEventListener('focusin',e=>closeTipMenus(e.target.closest('.tipMenu')))

// Used for code verification, editing, deletion and supporter priority. Actions
// have their own submit handler and never forward form data to the page form.
function actionDialog(name){
 const dialog=document.createElement('dialog')
 const rev=revision
 dialog.id=name
 dialog.className='intake actionDialog'
 dialog.dataset.ready='true'
 dialog.setAttribute('aria-labelledby',name+'Title')
 main.append(dialog)
 const active=()=>dialog.open&&dialog.isConnected&&revision===rev
 const close=()=>{if(!dialog.dataset.busy)dialog.close()}
 dialog.oncancel=e=>{if(dialog.dataset.busy)e.preventDefault()}
 dialog.onclose=()=>{dialog.replaceChildren();dialog.remove()}
 function renderForm(title,body,onSubmit){
  dialog.innerHTML=`<div class="dialogTitle"><h2 id="${name}Title">${title}</h2>
   <button type="button" aria-label="关闭" data-close>${icon('close')}</button></div>
   <form class="editor" autocomplete="off">${body}<output role="status"></output></form>`
  const f=dialog.querySelector('form')
  for(const b of dialog.querySelectorAll('[data-close]'))b.onclick=close
  dialog.onsubmit=async e=>{
   e.preventDefault();e.stopPropagation()
   if(!active()||dialog.dataset.busy||!onSubmit)return
   const output=f.querySelector('output')
   dialog.dataset.busy=f.dataset.busy='yes'
   f.inert=true
   dialog.querySelector('[data-close]').disabled=true
   output.textContent='提交中…'
   try{await onSubmit(f,e.submitter)}
   catch(error){
    if(!active())return
    output.textContent=['TypeError','TimeoutError'].includes(error.name)?'网络连接失败，请重试。':error.message
    output.scrollIntoView({block:'nearest'})
   }finally{
    dialog.dataset.busy=f.dataset.busy=''
    f.inert=false
    f.querySelectorAll('[data-unpick]').forEach(b=>b.disabled=false)
    const dismiss=dialog.querySelector('[data-close]')
    if(dismiss)dismiss.disabled=false
   }
  }
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
  dialog.querySelector('[autofocus]')?.focus({preventScroll:true})
  return f
 }
 return {dialog,renderForm,active}
}
function openTipEditor(action='manage',row){
 const target=id
 const {dialog,renderForm,active}=actionDialog('tipEditor')
 const title=action==='delete'?'删除投稿':action==='edit'?'编辑投稿':'管理投稿'
 const verify=renderForm(title,`
  <label class="codeInput">修改码
   <input type="password" name="code" spellcheck="false" autocomplete="off" maxlength="200" required autofocus placeholder="可直接粘贴专题标题和修改码">
  </label>
  <button type="button" data-reveal aria-label="显示修改码" aria-pressed="false">${icon('eye')}</button>
  <button type="submit" class="primary">验证修改码</button>`,async f=>{
   const code=codeFromReceipt(f.elements.code.value)
   if(!code)throw Error('请输入修改码')
   f.querySelector('output').textContent='正在验证…'
   const {tip}=await api('ownTip',{id:target,row,code})
   if(!active())return
   f.elements.code.value=''
   const credentials={code,row:tip.id,version:tip.version}
   if(action==='delete')confirmDelete(tip,credentials)
   else editor(tip,credentials)
  })
 verify.elements.code.onpaste=e=>{
  const text=e.clipboardData?.getData('text/plain')
  if(!text||!/[\r\n]/.test(text))return
  e.preventDefault()
  verify.elements.code.value=codeFromReceipt(text)
 }
 verify.querySelector('[data-reveal]').onclick=e=>{
  const input=verify.elements.code
  const reveal=input.type==='password'
  input.type=reveal?'text':'password'
  e.currentTarget.setAttribute('aria-pressed',String(reveal))
  e.currentTarget.setAttribute('aria-label',reveal?'隐藏修改码':'显示修改码')
 }
 function finish(tip,heading,message,remove){
  changedTopic(target)
  if(!active())return
  if(remove&&currentView?.tips?.some(t=>t.id===tip.id)){
   updateParticipation({...currentView,tips:currentView.tips.filter(t=>t.id!==tip.id)})
  }
  renderForm(heading,`<p class="resultText" role="status">${message}</p><button type="button" class="primary" data-close autofocus>完成</button>`)
 }
 function confirmDelete(tip,credentials){
  renderForm('删除投稿',`
   <p class="prose tipExcerpt">${escape(tip.note||'共 '+tip.attachments.length+' 个附件')}</p>
   <p class="resultText">确认删除这条投稿${tip.attachments.length?'和全部附件':''}？删除后无法恢复。</p>
   <div class="confirmActions"><button type="button" class="plain" data-close>取消</button>
    <button type="submit" class="primary">确认删除</button></div>`,async()=>{
    await api('deleteTip',{id:target,...credentials})
    finish(tip,'投稿已删除','这条投稿和修改码已失效。',true)
   })
 }
 function editor(tip,credentials){
  const privateOnly=tip.state==='private'
  const hint=privateOnly?'只有专题管理员可见。':tip.state==='approved'?
   '修改后原稿将暂时下架，重新审核通过后再公开。':'修改后交由专题管理员审核，通过后正文和附件会一起公开。'
  const f=renderForm('编辑投稿',`
   <div class="byline"><span class="badge ${tip.state}">${tipStates[tip.state]}</span><time>${stamp(tip.created)}</time></div>
   <p class="hint">${hint}</p>
   ${tipContentField()}
   ${fileFields(true)}
   <div class="confirmActions"><button type="button" class="remove" data-delete-own>删除投稿</button>
    <button class="primary" type="submit">${privateOnly?'保存修改':'保存并提交审核'}</button></div>`,async form=>{
     const note=form.elements.note.value.trim()
     const result=await form.transfer(target,{note},revision)
     if(!result)return
     const msg=!result.changed?'内容未变化。':privateOnly?'修改已保存，仅专题管理员可见。':'已重新提交审核，通过后会公开。'
     finish(tip,result.changed?'已保存修改':'投稿未修改',msg+'原修改码仍然有效。',result.changed)
    })
  f.dataset.editing='true'
  f.elements.note.value=tip.note
  wireAttachments(f,tip.attachments,credentials)
  f.querySelector('[data-delete-own]').onclick=()=>confirmDelete(tip,credentials)
 }
}
