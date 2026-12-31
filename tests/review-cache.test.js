import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {fixture,registration,git,put} from './fixture.js'
import {repository} from '../service/common.js'
import {worktreeVersions} from '../service/worktree.js'
import {api} from '../service/server.js'
import {cacheKey,reviewCache} from '../plugins/workspace/review-cache.js'
import {lineWindow,offsetOf} from '../plugins/workspace/lines.js'

test('review cache enforces aggregate byte, count and idle budgets and isolates sessions',()=>{
  let now=1
  const cache=reviewCache({now:()=>now,limit:2,idle:50,bytes:4200})
  const one={session:{}},two={session:{}}
  const key=(c,path='demo.lua')=>cacheKey(c,'file',{repo:'demo',path})
  const a=key(one),b=key(two),c=key(one,'other.lua')
  assert.notEqual(a,b)
  assert.equal(key({...one}),a)
  const pair={version:'v0',data:{left:'α',right:'🌻'}}
  cache.put(a,pair)
  const charge=cache.size
  assert.ok(charge>=2*(pair.data.left.length+pair.data.right.length))
  cache.put(b,{rows:[{hash:'123'}]})
  now+=25
  assert.equal(cache.get(a),pair)
  cache.put(c,{data:{files:[]}})
  assert.equal(cache.get(b),undefined)
  assert.equal(cache.count,2)
  cache.put(c,{data:{left:'x'.repeat(600),right:''}})
  assert.equal(cache.get(a),undefined)
  assert.ok(cache.size<=4200)
  cache.put(c,{data:{left:'x'.repeat(8000),right:''}})
  assert.equal(cache.count,0)
  assert.equal(cache.size,0)
  cache.put(a,pair)
  now+=30
  assert.equal(cache.get(a),pair)
  now+=22
  assert.equal(cache.get(a),pair)
  now+=51
  assert.equal(cache.get(a),undefined)
  assert.equal(cache.size,0)
})

test('idle cache releases entries without another lookup',async()=>{
  const cache=reviewCache({idle:12})
  cache.put('x',{git:{refs:[]}})
  await new Promise(resolve=>setTimeout(resolve,60))
  assert.equal(cache.count,0)
  assert.equal(cache.size,0)
})

function monitored(t,options={}) {
  const streams=[]
  function listen(name,params,fn) {
    const event=new EventEmitter()
    const stream={name,change:path=>fn('rename',path),event,closed:false}
    event.close=()=>{stream.closed=true}
    streams.push(stream)
    return event
  }
  const watcher=worktreeVersions({listen,...options})
  t.after(()=>watcher.close())
  return {streams,...watcher}
}

test('version hints skip Git noise and ignored output but include staged, ignored-rule and real paths',async t=>{
  const {repo,file,g}=await fixture(t)
  file('.gitignore','cache/\n*.log\n')
  let time=0
  const w=monitored(t,{now:()=>time})
  const probe=()=>w.version(repo)
  const first=await probe()
  const {change}=w.streams[0]
  change('.git/refs/heads/main')
  change('.git/logs/HEAD')
  change('cache/a')
  change('a\nb.log')
  assert.equal(await probe(),first)
  assert.equal(await probe(),first)
  change('cache/b')
  change('demo.lua')
  const second=await probe()
  assert.notEqual(second,first)
  assert.equal(await probe(),second)
  const dirty=async change=>{
    const before=await probe()
    change()
    const after=await probe()
    assert.notEqual(after,before)
    assert.equal(await probe(),after)
  }
  await dirty(()=>change('.git/info/exclude'))
  await dirty(()=>change('.gitignore'))
  await dirty(()=>change(undefined))
  await dirty(()=>change(':(glob)src'))
  await dirty(()=>{for(let i=0;i<300;i++) change('cache/'+i)})
  await dirty(()=>w.invalidate(repo.name))
  await dirty(()=>g('add','.gitignore'))
  await dirty(()=>{time+=60001})
  assert.equal(w.streams.length,1)
})

test('linked index outside the watched folder, eviction, errors and shutdown invalidate tokens',async t=>{
  const {root,entry,repo,g}=await fixture(t)
  const linked=root+'/secondary'
  g('worktree','add','-qb','secondary',linked,'HEAD')
  entry.repos.push(registration(linked))
  const branch=await repository(entry,linked)
  assert.equal(branch.gitDir.startsWith(linked+'/'),false)
  const w=monitored(t,{limit:1})
  const first=await w.version(branch)
  put(linked,'demo.lua','print(2)\n')
  git(linked,'add','demo.lua')
  const second=await w.version(branch)
  assert.notEqual(first,second)
  await w.version(repo)
  assert.equal(w.streams[0].closed,true)
  w.streams[1].event.emit('error',new Error('watcher unavailable'))
  assert.equal(w.streams[1].closed,true)
  assert.notEqual(await w.version(branch),second)
  w.close()
  assert.equal(w.streams.every(s=>s.closed),true)
  const fallback=worktreeVersions({listen:()=>{throw Error('unsupported')}})
  assert.notEqual(await fallback.version(repo),await fallback.version(repo))
  fallback.close()
})

test('a second file event arriving during check-ignore cannot be discarded',async t=>{
  const {repo}=await fixture(t)
  const w=monitored(t)
  const before=await w.version(repo)
  const {change}=w.streams[0]
  let finish,started
  const waiting=new Promise(r=>{started=r})
  const slow={...repo,git:(_,options)=>new Promise(r=>{finish=()=>r({text:options.input});started()})}
  change('cache/x')
  const pending=w.version(slow)
  await waiting
  change('demo.lua')
  const check=w.version(repo)
  finish()
  assert.equal(await pending,before)
  const after=await check
  assert.notEqual(after,before)
  assert.equal(await w.version(repo),after)
})

test('a stable file list does not hide changed contents, and a changed HEAD changes the branch digest',async t=>{
  const {entry,root,name,file,record}=await fixture(t)
  const server=api({environmentId:'test',workspaces:[entry]})
  t.after(()=>server.close())
  const signal=new AbortController().signal
  const read=(op,body)=>server.call(op,{root,repo:name,environmentId:'test',...body},signal)
  const meta=await read('state',{probe:true,local:true})
  assert.ok(meta.disk)
  const known=meta.stamp
  assert.equal((await read('state',{probe:true,known})).git,undefined)
  const params={hash:null,parent:meta.git.head}
  file('demo.lua','local n = 2\nprint(n)\n')
  const list=await read('changes',params)
  const target={...params,...list.files[0]}
  const old=await read('file',target)
  assert.deepEqual(await read('file',{...target,known:old.stamp}),{unchanged:true})
  file('demo.lua','local n = 3\nprint(n)\n')
  assert.deepEqual(await read('changes',{...params,known:list.stamp}),{unchanged:true})
  const next=await read('file',{...target,known:old.stamp})
  assert.match(next.right,/n = 3/)
  assert.notEqual(next.stamp,old.stamp)
  const head=record('update')
  assert.equal((await read('state',{probe:true,known})).git.head,head)
  await assert.rejects(read('changes',params),{code:'STALE'})
})

test('editor windows keep UTF-16 columns, CRLF and an empty final line',()=>{
  const source='one\r\n🦉 two\r\nend\n'
  assert.equal(offsetOf(source,1,3),source.indexOf('two'))
  assert.deepEqual(lineWindow(source,1,2),['🦉 two','end'])
  assert.deepEqual(lineWindow(source,3,6),[''])
  assert.deepEqual(lineWindow(source,4,6),[])
  assert.equal(offsetOf(source,-1),null)
})
