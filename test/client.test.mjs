import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=readFileSync(new URL('../docs/client.js',import.meta.url),'utf8')
const context={}
runInNewContext(source,context)
const {makeReader}=context
function storage(){
 const items=new Map()
 return {getItem:k=>items.get(k),setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k),items}
}
test('重复导航合并请求，公共列表在本标签内复用并按时刷新',async()=>{
 let time=100,calls=0
 const disk=storage(),response={topics:[{id:'a'}]}
 const load=async()=>{calls++;return response}
 const cache=makeReader(load,disk,()=>time)
 const one=cache.read('list')
 assert.equal(one,cache.read('list'))
 assert.equal(await one,response)
 assert.equal(calls,1)
 assert.equal(cache.peek('list').stale,false)
 time+=31000
 const restored=makeReader(load,disk,()=>time)
 assert.equal(restored.peek('list').stale,true)
 assert.equal(restored.peek('list').data.topics[0].id,'a')
 assert.equal(calls,1)
 time+=1800000
 assert.equal(restored.peek('list'),undefined)
 assert.equal(disk.items.size,0)
})
test('管理信息和修改码不入浏览器存储，退出后丢弃未完成的管理请求',async()=>{
 let time=0,finish
 const disk=storage()
 const cache=makeReader(()=>new Promise(resolve=>{finish=resolve}),disk,()=>time)
 const args={id:'evt'}
 for(const key of ['manage:evt','mine','queue','edit:evt','ownTip:evt'])cache.set(key,{note:'sample',editCode:'private'})
 assert.equal(disk.items.size,0)
 time=60000
 assert.equal(cache.peek('manage',args).data.note,'sample')
 const pending=cache.read('manage',args)
 cache.clearPrivate()
 finish({note:'old'})
 await pending
 for(const action of ['manage','edit','ownTip'])assert.equal(cache.peek(action,args),undefined)
 assert.equal(cache.peek('mine'),undefined)
 assert.equal(cache.peek('queue'),undefined)
})
test('专题与完整支持者名单跨刷新复用，修改只使对应专题失效',async()=>{
 let time=100
 const disk=storage()
 const make=()=>makeReader(()=>{throw Error('不应阻塞读取')},disk,()=>time)
 const cache=make()
 for(const no of [1,2])for(const kind of ['view','supporters']){
  cache.set(kind+':'+no,{topic:{id:'t'+no,eventNo:no},count:no})
 }
 time+=60000
 const after=make()
 assert.equal(after.peek('view',{id:'1'}).stale,true)
 assert.equal(after.peek('supporters',{id:'1'}).data.count,1)
 after.invalidateTopic('t1',1)
 const next=make()
 for(const kind of ['view','supporters']){
  assert.equal(next.peek(kind,{id:'1'}),undefined)
  assert.equal(next.peek(kind,{id:'2'}).data.count,2)
 }
 time+=1800000
 assert.equal(next.peek('view',{id:'2'}),undefined)
})
test('发表或移除支持后立即重排缓存，忽略旧列表响应并在返回时后台核准',async()=>{
 const disk=storage()
 let finish
 const cache=makeReader(()=>new Promise(resolve=>{finish=resolve}),disk)
 const before={topics:[{id:'B',eventNo:10,supporterCount:2},{id:'A',eventNo:9,supporterCount:2}]}
 const rows=c=>Array.from(c.peek('list').data.topics,t=>[t.eventNo,t.supporterCount])
 cache.set('list',before)
 const pending=cache.read('list')
 cache.updateSupportCount('A',3)
 finish(before)
 await pending
 assert.deepEqual(rows(cache),[[9,3],[10,2]])
 assert.equal(cache.peek('list').stale,true)
 const restored=makeReader(()=>{},disk)
 assert.deepEqual(rows(restored),rows(cache))
 cache.updateSupportCount('A',2)
 assert.deepEqual(rows(cache),[[10,2],[9,2]])
 const next=cache.read('list')
 finish(before)
 await next
 assert.equal(cache.peek('list').stale,false)
})
test('过期响应不覆盖新数据，撤下和删除后的记录不再复用',async()=>{
 let fail
 const cache=makeReader(()=>new Promise((_,reject)=>{fail=reject}),null)
 const a={id:'event'}
 const read=cache.read('view',a)
 cache.invalidate('view',a)
 cache.set('view:event',{tips:[]})
 fail(Object.assign(Error('deleted'),{status:404}))
 await assert.rejects(read)
 assert.equal(cache.peek('view',a).data.tips.length,0)
 const fresh=cache.read('view',a)
 fail(Object.assign(Error('deleted'),{status:404}))
 await assert.rejects(fresh)
 assert.equal(cache.peek('view',a),undefined)
})
