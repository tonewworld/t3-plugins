import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {symlinkSync} from 'node:fs'
import {fixture,put} from './fixture.js'
import {searchProject,snippet,invalidateSearch} from '../service/search.js'

const config={rg:execFileSync('/usr/bin/which',['rg'],{encoding:'utf8'}).trim()}

test('empty quick open skips the inventory, and a deep preview is a bounded CRLF window',async t=>{
  const {file,entry}=await fixture(t)
  const empty=await searchProject({rg:'/unavailable'},entry,{kind:'file',query:' '},new AbortController().signal)
  assert.deepEqual(empty,{matches:[],limited:false,partial:false})
  file('long.lua','-- line\r\n'.repeat(40000)+'z'.repeat(4100)+'\r\nend\r\n')
  const {first,lines}=await snippet(entry,{file:'demo/long.lua',line:40001})
  assert.equal(first,39930)
  assert.equal(lines[69],'-- line')
  assert.equal(lines[70].length,4000)
  assert.deepEqual(lines.slice(71),['end',''])
  assert.equal((await snippet(entry,{file:'demo/long.lua',line:32100})).lines.length,151)
})
test('workspace finder is literal, bounded, UTF-16 aware and scoped to the registered root',async t=>{
  const {file,entry,root,dir}=await fixture(t)
  file('UI/面板.lua','-- 🌻 进度 Trigger(s)\n')
  file('readme.md','Trigger(s)\n')
  file('feature.cs','trigger(s)\n')
  file('notes.txt','--help\n')
  file('.gitignore','excluded.lua\n')
  file('excluded.lua','Trigger(s)\n')
  put(dir,'outside.lua','Trigger(s)\n')
  symlinkSync(dir+'/outside.lua',root+'/link.lua')
  const search=(query,filter='all',kind='text')=>searchProject(config,entry,{query,filter,kind},new AbortController().signal)
  assert.equal((await search('Trigger(s)')).matches.length,3)
  assert.equal((await search('TRIGGER(S)','code')).matches.length,2)
  assert.deepEqual((await search('trigger(s)','lua')).matches,
    [{file:'demo/UI/面板.lua',line:1,col:'-- 🌻 进度 '.length+1,excerpt:'-- 🌻 进度 Trigger(s)'}])
  assert.equal((await search('ui/面板','lua','file')).matches[0].file,'demo/UI/面板.lua')
  assert.equal((await search('--help')).matches.length,1)
  assert.deepEqual((await search('[')).matches,[])
  assert.equal((await search('.git/','all','file')).matches.length,0)
  file('many.txt','every-line\n'.repeat(1000))
  const large=await search('every-line')
  assert.equal(large.matches.length,160)
  assert.equal(large.limited,true)
  await assert.rejects(search('q\n'),/单行/)
  await assert.rejects(search('q','other'),/文件类型/)
  await assert.rejects(searchProject(config,entry,{query:'xx',kind:'file'},AbortSignal.abort()),{name:'AbortError'})
})

test('quick open ranks across the full inventory and refreshes a bounded recent list',async t=>{
  const {file,entry}=await fixture(t)
  const cfg={...config}
  t.after(()=>invalidateSearch(cfg))
  for(let i=0;i<205;i++) file('res/OrbitUI'+i+'.png','')
  file('res/OrbitUI.png','')
  file('view/OrbitUI.lua','')
  file('view/OrbitUIHandler.lua','')
  file('other/OrbitUIHandler.lua','')
  file('other/OrbitUIPanel.lua','')
  const find=(query,extra={})=>searchProject(cfg,entry,{kind:'file',query,...extra},new AbortController().signal)
  const top=await find('orbitui',{limit:3})
  assert.match(top.matches[0].file,/OrbitUI\.lua$/)
  assert.ok(top.matches.every(m=>m.file.endsWith('.lua')))
  assert.ok(top.limited)
  assert.equal((await find('orbitui.png')).matches[0].file,'demo/res/OrbitUI.png')
  const recent=['demo/other/OrbitUIHandler.lua','demo/missing.lua']
  assert.deepEqual((await find('',{recent})).matches,[{file:recent[0]}])
  assert.equal((await find('orbituihandler',{recent})).matches[0].file,recent[0])
  assert.equal((await find('view handler',{recent})).matches[0].file,'demo/view/OrbitUIHandler.lua')
  file('added.lua','')
  assert.deepEqual((await find('added')).matches,[])
  assert.equal((await find('added',{refresh:true})).matches[0].file,'demo/added.lua')
  await assert.rejects(find('t',{recent:new Array(150).fill('f')}),/最近文件/)
  await assert.rejects(find('t',{limit:3000}),/数量/)
})

test('first source hit streams before the final response, paths and snippets remain scoped',async t=>{
  const {file,root,entry,dir}=await fixture(t)
  const line='-- 🟠 可见.[]'
  file('alpha.lua',Array(70).fill(line).join('\n'))
  file('alpha.txt',line)
  const progress=[]
  const result=await searchProject(config,entry,{kind:'text',query:'可见.[]'},new AbortController().signal,
    rows=>progress.push(rows))
  assert.equal(progress[0].length,1)
  assert.equal(progress[0][0].file,'demo/alpha.lua')
  assert.equal(result.matches.at(-1).file,'demo/alpha.txt')
  assert.deepEqual(progress.flat(),result.matches)
  const data=await snippet(entry,{file:'demo/alpha.lua',line:16})
  assert.equal(data.lines[15],line)
  await assert.rejects(snippet(entry,{file:'demo/alpha.lua',line:0}),/行号/)
  put(dir,'outside.txt','no')
  symlinkSync(dir+'/outside.txt',root+'/external.txt')
  await assert.rejects(snippet(entry,{file:'external.txt'}),/符号链接/)
  await assert.rejects(snippet(entry,{file:'../outside.txt'}),/路径/)
})
