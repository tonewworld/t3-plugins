import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { luaService } from '../service/lua.js'
import { inspectBuffer } from '../service/symbols.js'
import { storeDir } from '../service/profiles.js'
import navigation from '../service/pinpoint/navigation.js'
import { documentation } from '../service/pinpoint/documentation.js'
import { createServer, ORIGIN } from '../service/server.js'
import { fixture } from './fixture.js'

const core = { ...navigation,documentation }
const rg = execFileSync('/usr/bin/which',['rg'],{encoding:'utf8'}).trim()
const listen = async (t,server) => {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{ server.closeAllConnections(); server.close() })
  return 'http://127.0.0.1:'+server.address().port
}
async function lab(t) {
  const f = await fixture(t)
  const calls = []
  const model = { ids:[1],confidence:100 }
  const url = await listen(t,http.createServer(async (req,res)=>{
    if (req.url==='/v1/models') return res.end(JSON.stringify({data:[{id:'example/model'}]}))
    assert.equal(req.url,'/v1/chat/completions')
    const chunks = []
    for await (const data of req) chunks.push(data)
    const body = JSON.parse(Buffer.concat(chunks))
    calls.push({ payload:JSON.parse(body.messages[1].content),body })
    if (model.delay) await delay(model.delay)
    res.end(JSON.stringify({ choices:[{message:{content:JSON.stringify(model)}}] }))
  }))
  const config = { workspaces:[f.entry], environmentId:'local', token:randomBytes(32).toString('base64url'),
    rg, dataDir:path.join(f.dir,'store'), magpieBaseUrl:url+'/v1' }
  f.entry.luaRoots=[f.name]
  const app = luaService(config)
  t.after(()=>app.close())
  const source='function run()\n  obj:resolveItem(42)\nend\n'
  f.file('main.lua',source)
  f.file('a.lua','--- first rule\nfunction A:resolveItem(id)\n  return id\nend\n')
  f.file('b.lua','function B:resolveItem(id)\nend\n')
  const input={file:'demo/main.lua',source,offset:source.indexOf('resolveItem')}
  const call=(op,params={},signal=new AbortController().signal)=>app.request(f.entry,op,params,signal)
  return { ...f, app,call,calls,model,config,input }
}

test('buffer navigation keeps UTF-16 columns, shadowed locals, method calls and documentation',()=>{
  const source='--- 开始\nlocal level = 1\nif ok then\n  local level = level\n  print("🚀",level)\nend\nreturn level'
  const lookup = (text,offset) => inspectBuffer(core,text,'src.lua',offset)
  const outer = lookup(source,source.indexOf('level'))
  assert.deepEqual(outer.local.locations.map(x=>x.row),[3,6])
  assert.equal(outer.local.doc.comments,'开始')
  const inner = lookup(source,source.indexOf('level = level'))
  assert.deepEqual(inner.local.locations.map(x=>x.row),[4])
  assert.equal(lookup(source,source.indexOf('level)')).local.locations[0].row,3)
  const method = 'function Panel:open()\r\n  self:render()\r\nend\r\nfunction Panel:render()\r\nend'
  assert.equal(lookup(method,method.indexOf('render')).local.locations[0].row,3)
  assert.deepEqual(lookup(method,method.lastIndexOf('render')).confirmed,[{row:1,col:7}])
  assert.equal(lookup(method,0),null)
})

test('rules preview is local, provider sees only matched rules, fingerprints survive restart and clear',async t=>{
  const {call,calls,input,config,entry} = await lab(t)
  const initial = await call('settings')
  const settings = { ...initial.settings, projectSemantics:[
    {symbols:['resolveItem'],receiver:['obj'],prompt:'Prefer A for {symbol}.'},
    {symbols:['unrelated'],prompt:'must stay private'}
  ] }
  await call('save',{settings})
  await assert.rejects(call('save',{settings:{...settings,projectSemantics:[{prompt:'unconditional'}]}}),/规则/)
  const preview=await call('preview',input)
  assert.equal(preview.matches[0]?.prompt,'Prefer A for resolveItem.')
  assert.equal(calls.length,0)
  const first = await call('resolve',input)
  assert.equal(first.locations[0].file,'demo/a.lua')
  assert.equal(first.doc.comments,'first rule')
  assert.equal(first.ruleCount,1)
  assert.equal(calls[0].payload.projectConventions,'Prefer A for resolveItem.')
  assert.equal(calls[0].body.thinking.type,'disabled')
  assert.ok(!JSON.stringify(calls[0].payload).includes(entry.root))
  assert.equal((await call('resolve',input)).cache,'memory')
  assert.equal(calls.length,1)
  const dir=storeDir(config,entry)
  const raw=fs.readFileSync(path.join(dir,'choices-v1.json'),'utf8')
  assert.doesNotMatch(raw,/resolveItem|\.lua|first rule/)
  const other=luaService(config)
  const res=await other.request(entry,'resolve',input,new AbortController().signal)
  assert.equal(res.cache,'disk')
  other.close()
  assert.equal(calls.length,1)
  const cleared=await call('clear')
  assert.equal(cleared.cache.entries,0)
  assert.deepEqual(await call('models'),['example/model'])
  assert.equal((await call('resolve',input)).cache,'miss')
  assert.equal(calls.length,2)
})

test('explicit roots and exclusions never silently expand to an entire repository',async t=>{
  const {call,calls,entry,input,file,name}=await lab(t)
  file('subset/init.lua','return {}')
  entry.luaRoots=[path.join(name,'subset')]
  await assert.rejects(call('resolve',input),/源码目录/)
  await assert.rejects(call('preview',input),/源码目录/)
  await assert.rejects(call('excerpt',{file:input.file,row:0,col:9,symbol:'run'}),/源码目录/)
  entry.luaRoots=[name]
  entry.exclude=[path.join(name,'private')]
  file('private/copy.lua',input.source)
  await assert.rejects(call('resolve',{...input,file:'demo/private/copy.lua'}),/源码目录/)
  assert.equal(calls.length,0)
})

test('shared work, cancellation, confidence picker, out-of-range IDs, dirty buffers and stale hits', async t=>{
  const {call,calls,model,input,file}=await lab(t)
  model.delay = 100
  const cancel = new AbortController()
  const one = call('resolve',input,cancel.signal)
  const two = call('resolve',input)
  setTimeout(()=>cancel.abort(),30)
  await assert.rejects(one,{name:'AbortError'})
  assert.equal((await two).locations[0].file,'demo/a.lua')
  assert.equal(calls.length,1)
  file('a.lua','-- gone\n')
  try { const result=await call('resolve',input); assert.notEqual(result.locations[0]?.file,'demo/a.lua') }
  catch (error) { assert.equal(error.code,'STALE') }
  await call('clear')
  model.delay=0
  model.confidence=20
  const req={...input,dirty:[{file:'demo/a.lua',source:'function X:resolveItem(item)\nend'}]}
  const picker=await call('resolve',req)
  assert.equal(picker.decision,'confirm')
  assert.equal(picker.locations[0].recommended,true)
  assert.equal(picker.locations.length,2)
  assert.match(picker.locations[0].line,/function X:/)
  model.ids=[999]
  await assert.rejects(call('resolve',req),/候选编号/)
  await assert.rejects(call('resolve',{...req,file:'../escape.lua'}))
  assert.equal((await call('excerpt',{file:'demo/b.lua',row:0,col:11,symbol:'resolveItem'})).lines[0],'function B:resolveItem(id)')
})

test('method references include proven local calls and valid cross-file hits even when model omits locals',async t=>{
  const {call,model,calls,file}=await lab(t)
  const source='function Panel:open()\n self:draw()\nend\nfunction Panel:draw()\nend'
  file('main.lua',source)
  file('external.lua','panel:draw()')
  const request={file:'demo/main.lua',source,offset:source.lastIndexOf('draw')}
  model.ids=[1]
  const out=await call('resolve',request)
  assert.equal(out.mode,'references')
  assert.equal(calls.length,1)
  assert.deepEqual(out.locations.map(x=>x.file),['demo/external.lua','demo/main.lua'])
  file('external.lua','-- no longer active')
  await call('clear')
  const local=await call('resolve',request)
  assert.equal(local.locations.length,1)
  assert.equal(local.sent,0)
  assert.equal(calls.length,1)
})

test('packaged T3 main-window preflight and POST work after desktop origin stripping only with a bound client',async t=>{
  const {config,root}=await lab(t)
  const url=await listen(t,createServer(config))
  // Use raw HTTP to simulate Electron removing Origin and Sec-Fetch-*.
  const send=(method,headers)=>new Promise((resolve,reject)=>{
    const req=http.request(url+'/v1/repos',{method,headers},res=>{
      res.resume()
      res.on('end',()=>resolve(res))
    })
    req.on('error',reject)
    req.end(method==='POST'?JSON.stringify({environmentId:'local',root}):undefined)
  })
  const options={'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type, x-my-t3-client'}
  const preflight=await send('OPTIONS',options)
  assert.equal(preflight.statusCode,204)
  assert.equal(preflight.headers['access-control-allow-origin'],ORIGIN)
  assert.match(preflight.headers['access-control-allow-headers'],/x-my-t3-client/i)
  assert.equal((await send('OPTIONS',{})).statusCode,403)
  assert.equal((await send('OPTIONS',{...options,Origin:'https://other.invalid'})).statusCode,403)
  const headers={'Content-Type':'application/json',Authorization:'Bearer '+config.token,'X-My-T3-Client':'desktop-v1'}
  const ok=await send('POST',headers)
  assert.equal(ok.statusCode,200)
  assert.equal(ok.headers['access-control-allow-origin'],ORIGIN)
  for (const invalid of [{Origin:'null'},{Origin:'https://other.invalid'},{'Sec-Fetch-Site':'cross-site'},
    {Authorization:''},{Authorization:'Bearer other'},{'X-My-T3-Client':''},{Host:'unregistered'}]) {
    assert.equal((await send('POST',{...headers,...invalid})).statusCode,403)
  }
})

test('loopback rejects wrong host, origin, token, workspace, method and arbitrary actions',async t=>{
  const {config,root,name}=await lab(t)
  const url=await listen(t,createServer(config))
  const headers={Origin:ORIGIN,Authorization:'Bearer '+config.token,'Content-Type':'application/json'}
  const exec=(action,extra={},h={},method='POST')=>fetch(url+'/v1/'+action,{method,headers:{...headers,...h},
    ...(method==='POST'?{body:JSON.stringify({environmentId:'local',root,repo:name,...extra})}:{})})
  assert.equal((await exec('repos',{},{} ,'OPTIONS')).status,204)
  assert.equal((await exec('repos',{},{Origin:'null'})).status,403)
  assert.equal((await exec('repos',{},{Authorization:'bad'})).status,403)
  assert.equal((await exec('repos',{},{} ,'GET')).status,403)
  assert.equal((await exec('repos',{environmentId:'remote'})).status,400)
  assert.equal((await exec('repos',{root:'/'})).status,400)
  assert.equal((await exec('exec',{args:['reset']})).status,400)
  const mismatch=await new Promise(resolve=>{
    const req = http.request(url+'/v1/repos',{method:'POST',headers:{...headers,Host:'other'}},res=>{res.resume();resolve(res.statusCode)})
    req.end('{}')
  })
  assert.equal(mismatch,403)
  assert.equal((await (await exec('state')).json()).data.path,name)
  assert.equal((await (await exec('history')).json()).data.rows.length,1)
  assert.equal((await (await exec('lua/settings')).json()).data.settings.provider,'magpie')
})
