import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {fixture} from './fixture.js'
import {operations} from '../service/operations.js'

function workflow({g,repo}) {
  const api=operations()
  const guard={busy:false,pending:false,view:'review'}
  const preview=(kind,hash,extra={})=>api.preview(repo,{...guard,kind,hash,
    expectedHead:g('rev-parse','HEAD'),expectedBranch:g('symbolic-ref','-q','HEAD'),...extra})
  const confirm=({ticket},extra={})=>api.confirm(repo,{...guard,ticket,...extra})
  const apply=async (...args)=>confirm(await preview(...args))
  return {preview,confirm,apply}
}

test('Drop replays later changes and preserves authors and messages, the old tip and remote',async t=>{
  const f=await fixture(t),{file,record,g}=f
  const {preview,confirm,apply}=workflow(f)
  const initial=g('rev-parse','HEAD')
  file('drop.txt','remove')
  const bad=record('drop only this')
  file('other.lua','return 42')
  g('add','.')
  g('commit','-qm','keep 你好\n\nbody','--author=Other Author <other@example.invalid>')
  file('demo.lua','return 1')
  const last=record('tip')
  const plan=await preview('drop',bad)
  assert.equal(plan.count,2)
  assert.equal(plan.base,initial)
  assert.equal(g('rev-parse','HEAD'),last)
  assert.equal(g('branch','--list',plan.backup),'')
  const done=await confirm(plan)
  assert.equal(g('rev-parse',plan.backup),last)
  assert.equal(g('rev-parse','HEAD'),done.head)
  assert.equal(g('branch','--show-current'),'local-main')
  assert.equal(g('rev-parse','@{upstream}'),initial)
  assert.equal(g('log','--format=%s'), 'tip\nkeep 你好\ninitial')
  assert.equal(g('show','-s','--format=%an %ae %B','HEAD^'),'Other Author other@example.invalid keep 你好\n\nbody')
  assert.equal(g('diff','--name-only',last,'HEAD'),'drop.txt')
  assert.equal(g('status','--porcelain'),'')
  await assert.rejects(confirm(plan),/过期/)
  const oldParent=g('rev-parse','HEAD^')
  await apply('drop',done.head)
  assert.equal(g('rev-parse','HEAD'),oldParent)
})

test('Drop on a branch with merges replays only descendants, preserving parent order and side commits',async t=>{
  const f=await fixture(t),{g,file,record}=f
  const {apply,preview}=workflow(f)
  g('switch','-qc','topic')
  file('topic.lua','drop');const drop=record('topic')
  file('keep.lua','independent');record('keep')
  g('switch','-q','local-main')
  file('main.lua','main')
  const main=record('main')
  g('merge','--no-ff','-qm','join','topic')
  const original=g('rev-parse','HEAD')
  const done=await apply('drop',drop)
  assert.equal(g('diff','--name-only',original,'HEAD'),'topic.lua')
  assert.equal(g('rev-parse','HEAD^1'),main)
  assert.equal(g('show','-s','--format=%s','HEAD^2'),'keep')
  assert.equal(g('rev-parse','topic^'),drop)
  assert.equal(g('rev-list','--count',drop+'..topic'),'1')
  await assert.rejects(preview('drop',done.head),/主线/)
  await apply('drop',done.head,{mainline:1})
  assert.equal(g('rev-parse','HEAD'),main)
})

test('Drop handles an initial commit and refuses to remove the sole commit',async t=>{
  const f=await fixture(t),{g,file,record}=f
  const {preview,apply}=workflow(f)
  const root=g('rev-parse','HEAD')
  await assert.rejects(preview('drop',root),/初始/)
  file('independent.lua','return true')
  record('keep')
  await apply('drop',root)
  assert.equal(g('rev-list','--count','HEAD'),'1')
  assert.equal(g('ls-files'),'independent.lua')
})

test('a conflicting Drop changes no ref, file, index or sequencer state',async t=>{
  const f=await fixture(t),{g,file,record}=f
  const {apply}=workflow(f)
  file('demo.lua','return 3\n')
  const bad=record('edit')
  file('demo.lua','return 4\n')
  record('depends on edit')
  const refs=g('show-ref')
  await assert.rejects(apply('drop',bad),/冲突/)
  assert.equal(g('show-ref'),refs)
  assert.equal(g('status','--porcelain'),'')
  assert.equal(g('show','HEAD:demo.lua'),'return 4')
})

for (const mode of ['soft','mixed','keep']) test('Reset '+mode+' affects only the chosen current branch and keeps a backup',async t=>{
  const f=await fixture(t),{g,name,file,record}=f
  const {apply}=workflow(f)
  const root=g('rev-parse','HEAD')
  file('new.lua','return 6')
  file('demo.lua','return 7')
  const old=record('later')
  const result=await apply('reset',root,{mode})
  assert.equal(result.head,root)
  assert.equal(g('rev-parse','HEAD'),root)
  assert.equal(g('rev-parse',result.backup),old)
  assert.equal(g('branch','--show-current'),'local-main')
  assert.equal(existsSync(name+'/new.lua'),mode!=='keep')
  assert.equal(g('diff','--cached','--name-only'),mode==='soft'?'demo.lua\nnew.lua':'')
  assert.equal(g('diff','--name-only'),mode==='mixed'?'demo.lua':'')
})

test('reset and drop reject cross-branch, dirty, stale, untrusted modes and ignored path collisions',async t=>{
  const f=await fixture(t),{g,file,record,name}=f
  const {preview,confirm,apply}=workflow(f)
  g('switch','-qc','other')
  file('outside','other')
  const outside=record('not on main')
  g('switch','-q','local-main')
  file('ignored.txt','old');const start=record('old')
  g('rm','ignored.txt')
  file('.gitignore','ignored.txt\n')
  const now=record('remove')
  file('ignored.txt','personal')
  for (const kind of ['drop','reset']) {
    await assert.rejects(preview(kind,outside,{mode:'keep'}),/当前分支历史/)
    await assert.rejects(preview(kind,start,{expectedHead:outside,mode:'keep'}),/刷新/)
    await assert.rejects(preview(kind,start,{busy:true}),/任务/)
  }
  await assert.rejects(preview('reset',start,{mode:'--hard'}),/方式/)
  await assert.rejects(preview('reset',now,{mode:'mixed'}),/已在此提交/)
  await assert.rejects(apply('reset',start,{mode:'keep'}),/本地文件/)
  await assert.rejects(apply('drop',now),/本地文件/)
  assert.equal(readFileSync(name+'/ignored.txt','utf8'),'personal')
  const pending=await preview('drop',now)
  file('demo.lua','new edits')
  await assert.rejects(confirm(pending),/干净/)
  assert.equal(g('rev-parse','HEAD'),now)
  assert.equal(g('branch','--list','backup/*'),'')
})
