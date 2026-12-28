import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Read-only article rendering must work on Pages without downloading Quill.
function renderer(){
 const source=readFileSync(new URL('../docs/article.js',import.meta.url),'utf8')
 const context={document:{addEventListener(){}},escape:v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')}
 runInNewContext(source,context)
 return context
}
test('中文专题标题优先在标点处分行，保留所有字和符号',()=>{
 const {headline}=renderer()
 for(const title of ['反馈记录，如何核对？','一个标题','日期：情况说明','第一行？第二行！','甲、乙、丙','活动 “2026”']){
  assert.equal(headline(title).replace(/<[^>]+>/g,''),title)
 }
 assert.match(headline('反馈记录，如何核对？'),/反馈记录，<\/span><span[^>]*>如何核对？/)
 assert(!headline('<unsafe>，示例').includes('<unsafe>'))
})
test('正文保留标题、列表、强调和可核对的来源',()=>{
 const {richText}=renderer()
 const output=richText([
  {insert:'所需资料'},{insert:'\n',attributes:{header:2}},
  {insert:'记录',attributes:{bold:true}},{insert:'\n',attributes:{list:'ordered'}},
  {insert:'来源',attributes:{link:'https://example.org/?x=1&y=2'}},{insert:'\n',attributes:{list:'ordered'}},
  {insert:'<请勿直接公开原件>'},{insert:'\n',attributes:{blockquote:true}}
 ])
 assert.match(output,/<h2>所需资料<\/h2><ol><li><strong>记录<\/strong><\/li><li><a /)
 assert(output.includes('x=1&amp;y=2'))
 assert(output.includes('</ol><blockquote>&lt;请勿直接公开原件&gt;</blockquote>'))
})
test('未获签名的图片不会复用之前会话的缓存',()=>{
 const {coverView}=renderer()
 assert(coverView({cover:'c',images:{c:'https://example.org/art'}}).includes('example.org'))
 assert.equal(coverView({cover:'c',images:{}}),'')
})
test('封面只接受 JPEG 预览，并且必须有当前图片的访问地址',()=>{
 const {coverView}=renderer()
 const t={cover:'sample',images:{sample:'https://example.org/img'},preview:'/9j/AAAA'}
 assert.match(coverView(t),/background-image:url\(data:image\/jpeg;base64,/)
 assert(!coverView({...t,preview:'/9j/AAAA");color:red;'}).includes('background-image'))
 assert.equal(coverView({...t,images:{}}),'')
})
