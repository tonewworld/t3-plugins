// The actual packaged T3 client, its own React/Registry, file tab, quote builder,
// CodeView, editor, and worker chunks. Only data from the desktop host is stubbed.
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {execFileSync} from 'node:child_process'
import {fixture,git,identity,put,registration} from './fixture.js'
import {createServer} from '../service/server.js'
const {chromium,_electron}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const folder=path.resolve(process.argv[2])
const electron=process.env.WORKSPACE_ELECTRON
const base=electron?'t3code://app':'https://t3-plugins.invalid'
const dispose=[]
const f=await fixture({after:fn=>dispose.push(fn)})
const {file,record,g,root,entry,name}=f
const initial=[
  '--- Activity progress',
  'local level = 8',
  'print(level)',
  'function Panel:open()',
  '  self:render()',
  'end',
  '',
  '--- Show current level',
  'function Panel:render()',
  '  return self.levelCount + level',
  'end','loadOtherFile()',''
].join('\n')
const before=initial.replace('level = 8','level = 3')
const after=initial.replace('level = 8','level = 12')
const sibling='--- Another file\nfunction loadOtherFile()\n  return 42\nend\n'
const longSource=['function Panel:open()','  self:farAway()','end',...Array(1500).fill('-- context'),
  'function Panel:farAway()','  return 1','end'].join('\n')
put(root,'long-panel.lua',longSource)
file('tools.lua',sibling)
file('demo.lua',before)
record('first panel')
file('demo.lua',initial)
const hash=record('update progress')
file('demo.lua',after)
file('ui/extra.lua','local value = 4\nreturn value\n')
const siblingRepo=path.join(root,'alternate')
git(root,'init','-q','-b','local-main',siblingRepo)
identity(siblingRepo)
put(siblingRepo,'demo.lua','local level = 1000\n')
git(siblingRepo,'add','.')
git(siblingRepo,'commit','-qm','other repository')
entry.repos.push(registration(siblingRepo))
const io={environmentId:'local',token:randomBytes(32).toString('base64url'),
  rg:execFileSync('/usr/bin/which',['rg'],{encoding:'utf8'}).trim(),workspaces:[entry],dataDir:path.join(f.dir,'state'),
  magpieBaseUrl:'http://127.0.0.1:1/v1'}
const server=createServer(io,{origin:base})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const port=server.address().port
const endpoint='http://127.0.0.1:'+port
const injected={token:io.token,port,environmentId:'local',workspaces:[{root,repos:[name,siblingRepo]}]}
function transform(filePath) {
  let js=fs.readFileSync(filePath,'utf8')
  if (filePath.endsWith('/plugins/workspace/connection.js')) js='export default '+JSON.stringify(injected)
  if (filePath.includes('/main-')) js+='\nwindow.lib={R:Z,DOM:E6,I18n:fu,Registry:rl};'
  if (filePath.endsWith('/plugins/workspace/index.js')) js=js.replace('roots.set(node,c)','roots.set(node,c);window.ws=c')
  if (filePath.includes('/ChatView-')) {
    js+='\nwindow.guard=myWorkspaceGuard;window.launcher=myLauncher;'
  }
  if (filePath.includes('/ChatMarkdown-')) js+='\nwindow.linkProbe={parse:V1,makeChip:x4};'
  if (filePath.includes('/FilePreviewPanel-')) {
    const read='ot=zt(o,me),{canReadFiles:lt}=ot,myCanEdit=P(o,de)'
    const file='q=or(o,s,z,p===void 0&&z!==null,me)'
    assert.ok(js.includes(read) && js.includes(file))
    js=js.replace(read,'ot={canReadFiles:true,isPending:false},{canReadFiles:lt}=ot,myCanEdit=true')
      .replace(file,'q=window.probeRead(z)')
      .replace('tr(r,i,a,v,s),Zo(c,v)','window.probeWrite(a,v)')
    js+='\nwindow.probe={panels:Ct,store:Se,quote:myNativeQuote,api:myT3,react:Z,Native:xc};'
  }
  return js
}
async function startElectron(){
  assert.match(path.basename(electron),/^Electron$/i,'Use a standalone Electron runtime')
  for(const file of fs.readdirSync(path.join(folder,'assets'))){
    if (/^(main|ChatView|ChatMarkdown|FilePreviewPanel)-.*\.js$/.test(file)) {
      put(f.dir,'modules/assets/'+file,transform(path.join(folder,'assets',file)))
    }
  }
  for(const file of ['connection.js','index.js']) {
    const rel='plugins/workspace/'+file
    put(f.dir,'modules/'+rel,transform(path.join(folder,rel)))
  }
  // Do not inherit the parent T3 process's ELECTRON_RUN_AS_NODE or credentials.
  const env={HOME:f.dir,PATH:process.env.PATH,LANG:'en_US.UTF-8',TMPDIR:f.dir,
    MY_T3_FIXTURE:JSON.stringify({root:f.dir,folder,endpoint})}
  return _electron.launch({executablePath:electron,args:[path.resolve('tests/electron-host.cjs')],env,timeout:15000})
}
let browser,page
try {
  browser=electron ? await startElectron() : await chromium.launch({headless:true,executablePath:process.env.CHROME,
    args:['--disable-gpu','--renderer-process-limit=2','--js-flags=--max-old-space-size=350']})
  page=electron ? await browser.firstWindow() : await browser.newPage({serviceWorkers:'block',viewport:{width:1120,height:870}})
} catch(error) {
  await cleanup()
  throw error
}
async function cleanup(){
  try { await browser?.close() } finally {
    server.closeAllConnections()
    server.close()
    for (const fn of dispose) fn()
  }
}
page.setDefaultTimeout(5700)
const bad=[], traffic=[]
const log=(...args)=>console.log(...args)
page.on('pageerror',error=>{bad.push(error.message);log('pageerror',error.stack?.slice(0,620))})
page.on('console',msg=>{if (['error','warning'].includes(msg.type())&&!msg.text().includes('net::ERR_FAILED')) log(msg.type(),msg.text().slice(0,360))})
page.on('requestfailed',req=>{if(req.url().startsWith(endpoint) && req.failure()?.errorText!=='net::ERR_ABORTED')log('requestfailed',req.failure())})
const shot=async name=>{
  if (process.env.TEST_IMAGES) await page.locator('#test-host').screenshot({path:path.join(process.env.TEST_IMAGES,name+'.png'),timeout:2500})
}
async function exercise() {
  if (electron) {
    server.on('request',req=>{if (req.method==='POST') traffic.push(req.url)})
  } else {
    await page.context().route('**/*',async route=>{
      const request=route.request()
      const url=new URL(request.url())
      if (url.origin===endpoint){
        if (request.method()==='POST') traffic.push(url.pathname)
        return route.continue()
      }
      const filePath=path.resolve(folder,'.'+(url.pathname==='/'?'/index.html':url.pathname))
      if(url.origin!==base||!filePath.startsWith(folder+'/')||!fs.existsSync(filePath)||fs.statSync(filePath).isDirectory())return route.abort()
      if (filePath.endsWith('.js')) return route.fulfill({contentType:'text/javascript',body:transform(filePath)})
      return route.fulfill({path:filePath})
    })
  }
  await page.routeWebSocket(/.*/, ws=>ws.close())
  await page.addInitScript(()=>{
    window.desktopBridge={getUpdateState:async()=>{delete window.desktopBridge;return {currentVersion:'0.1.18'}}}
  })
  await page.goto(base)
  await page.waitForFunction(()=>!!window.lib)
  await page.evaluate(async ({root,source,sibling,longSource})=>{
    const {R,DOM,I18n,Registry}=window.lib
    const {default:Tab}=await import('/assets/FilePreviewPanel-DbRTZirl.js')
    const {a:Titlebar,t:NativeTabs}=await import('/assets/RightPanelTabs-uh5EIi29.js')
    await import('/assets/ChatMarkdown-BcFG7Ecq.js')
    const h=R.createElement
    const host=document.createElement('section')
    host.id='test-host'
    host.style.cssText='position:fixed;display:flex;flex-direction:column;inset:0;z-index:1;background:var(--background,white);width:840px;height:850px;overflow:hidden'
    const main=document.querySelector('#root')
    if (main) main.style.visibility='hidden'
    document.body.append(host)
    const view=DOM.createRoot(host)
    const threadRef={environmentId:'local',threadId:'sample'}
    const props={environmentId:'local',threadRef,cwd:root,projectName:'Project',projectId:'demo',
      keybindings:[],availableEditors:[],composerDraftTarget:threadRef,openInShortcutEnabled:true,
      relativePath:null,revealLine:null,revealRequestId:0,workspaceMutationId:'v1',
      keptDocumentPaths:[],selectedFilePending:false,myPending:new Set(),
      onPendingChange:(path,pending)=>{window.pending=pending},
      onOpenFile:(path)=>window.openAt(path,null),
      myGuard:()=>({threadKey:'sample',read:true,write:true,model:true,busy:!!window.task,pending:!!window.pending})}
    const files={'demo/demo.lua':source,'demo/tools.lua':sibling,'demo/ui/extra.lua':'local value = 4\nreturn value\n',
      'long-panel.lua':longSource}
    const reads={}
    window.probeRead=path=>{
      if (!path) return {data:undefined,error:null,isPending:false,readError:null}
      if (reads[path]) return reads[path]
      const contents=files[path]||''
      return reads[path]={data:{path,contents,truncated:false,byteLength:contents.length},error:null,isPending:false,readError:null}
    }
    window.probeWrite=(path,text)=>{
      files[path]=text
      delete reads[path]
      show()
    }
    const show=()=>{
      const state=window.probe.panels.getState().byThreadKey['local:sample']
      const screen=state?.activeSurfaceId==='diff' ? h('div',null,'Native diff') : h(Tab,{...props})
      const tab=props.relativePath ? {kind:'file',relativePath:props.relativePath,id:'file:'+props.relativePath} :
        {kind:'files',id:'files'}
      const pane=state?.activeSurfaceId==='diff' ? screen : h(NativeTabs,{
        mode:'inline',open:true,selectionScope:'local:sample',environmentId:'local',activeSurfaceId:tab.id,surfaces:[tab],
        previewSessions:{},desktopByTabId:{},keybindings:[],pendingSurfaceIds:new Set(),terminalLabelsById:new Map(),
        myReview:{ref:threadRef,cwd:root,panels:window.probe.panels},
        onActivate:surface=>window.activated=surface.id,onCloseSurface:()=>{},onKeepFile:()=>{},
        onAddFiles:()=>{},filesAvailable:true,inlineSize:{width:host.clientWidth,observeRow:()=>()=>{},handlers:{}},widthStorageKey:'test-sidebar'
      },screen)
      view.render(h(I18n,null,h(Registry,null,pane)))
    }
    window.calls=[];window.quotes=[]
    window.openAt=(path,line)=>{
      window.calls.push({path,line})
      Object.assign(props,{relativePath:path,revealLine:line,revealRequestId:props.revealRequestId+1})
      show()
    }
    window.probe.panels.setState({openFile:(ref,file,line)=>window.openAt(file,line)})
    window.probe.panels.getState().open(threadRef,'diff')
    window.probe.panels.subscribe((next,prev)=>{
      if (next.byThreadKey['local:sample']?.activeSurfaceId!==prev.byThreadKey['local:sample']?.activeSurfaceId) show()
    })
    const add=window.probe.store.getState().addReviewComment
    window.probe.store.setState({addReviewComment:(target,comment)=>{
      add(target,comment)
      const saved=window.probe.store.getState().getComposerDraft(target)?.reviewComments?.find(row=>row.id===comment.id)
      window.quotes.push({target,comment:saved})
    }})
    window.testHost={view,props,show,reads,files}
    window.guardStatus=window.guard(props)
    const toolbar=document.createElement('div')
    toolbar.style.cssText='position:fixed;top:60px;right:10px;z-index:10;--workspace-controls-top:0px;--workspace-controls-right:10px;--workspace-topbar-height:42px'
    toolbar.id='test-toolbar'
    document.body.append(toolbar)
    const {makeChip,parse}=window.linkProbe
    const href=root+'/demo/demo.lua:5:8'
    const sample=makeChip(true,'local',true,true,['vscode'],root,new Map(),'light',threadRef,
      true,null,'Editor',undefined,null,null,false,null,null,null,()=>null,
      (meta,path)=>window.openAt(path,meta.line),null,()=>{throw Error('unexpected external navigation')},async()=>null)
    window.bar=DOM.createRoot(toolbar)
    window.switchHeader=(threadId='sample',rightPanelOpen=true)=>{
      const ref={...threadRef,threadId}
      const myWorkspaceButton=window.launcher(R,window.probe.panels,ref,root)
      window.bar.render(h(I18n,null,h(Registry,null,
      h(Titlebar,{myWorkspaceButton,showMaximizeControl:true,rightPanelOpen,maximized:false,onToggleMaximized:()=>{}},
        h('button',null,'native')),
      window.launcher(R,window.probe.panels,ref,root+'/unregistered'),
      sample(parse(href,root,root),href,true,undefined,'Call site'))))
    }
    window.switchHeader()
    window.searchKeys=0
    window.addEventListener('keydown',e=>{
      if (e.metaKey && (e.shiftKey && e.code==='KeyF' || e.code==='KeyP')) {window.searchKeys++;e.preventDefault()}
    },true)
    show()
  },{root,source:after,sibling,longSource})
  const button=(name,exact=true)=>page.locator('.mt-space').getByRole('button',{name,exact})
  const row=(n,side='')=>page.locator('.mt-space '+side+' [data-line="'+n+'"]').first()
  const assertPanel=async()=>{
    await page.locator('.mt-nav,.mt-failure').first().waitFor()
    assert.equal(await page.locator('.mt-failure').count(),0,'workspace unexpectedly fell back to native files')
    await page.locator('.mt-nav').waitFor()
  }
  await page.getByText('Native diff',{exact:true}).waitFor()
  const launch=page.getByRole('button',{name:'打开 v3cork 验收工作区'})
  assert.equal(await launch.count(),1)
  assert.equal(await launch.locator('img').evaluate(async icon=>{
    await icon.decode()
    return icon.naturalWidth
  }),64)
  assert.equal(await launch.evaluate(n=>n.closest('[data-workspace-titlebar-controls]')?.firstElementChild===n),true)
  await page.keyboard.press('Meta+Shift+f')
  await assertPanel()
  const textBox=page.getByLabel('搜索文件内容',{exact:true}),fileBox=page.getByLabel('搜索文件名',{exact:true})
  await textBox.waitFor()
  await page.keyboard.press('Escape')
  await page.evaluate(()=>window.probe.panels.getState().open(window.testHost.props.threadRef,'diff'))
  await page.getByText('Native diff',{exact:true}).waitFor()
  await launch.click()
  await assertPanel()
  assert.equal(await button('收起或展开会话').count(),0)
  if (process.env.WORKSPACE_PROFILE) {
    const {profile}=await import('./workspace-profile.mjs')
    await profile({page,traffic,file,record,button})
    assert.deepEqual(bad,[])
    return
  }
  const treeSearch=page.locator('.mt-native [role=searchbox][data-workspace-focus-default]')
  await treeSearch.click()
  await fileBox.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(()=>window.probe.panels.getState().byThreadKey['local:sample'].activeSurfaceId),'files')
  const quick=page.locator('.mt-find-file')
  await page.keyboard.press('Meta+p')
  await fileBox.fill('.lua')
  await quick.nth(1).waitFor()
  await page.keyboard.press('ArrowDown')
  assert.equal(await quick.nth(1).getAttribute('aria-selected'),'true')
  await page.keyboard.press('ArrowUp')
  assert.equal(await quick.first().getAttribute('aria-selected'),'true')
  await fileBox.fill('tools')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>window.ws.file==='demo/tools.lua' && !window.ws.jump)
  await page.keyboard.press('Meta+p')
  await quick.first().filter({hasText:'tools.lua'}).waitFor()
  await fileBox.fill('.lua')
  await quick.nth(1).waitFor()
  await shot('quick')
  await page.keyboard.press('Meta+Shift+f')
  await textBox.fill('level')
  const hits=page.locator('.mt-find-hit')
  await hits.nth(2).waitFor()
  const match=page.locator('.mt-finder .mt-match mark')
  await match.first().waitFor()
  const count=await page.evaluate(()=>window.calls.length)
  await hits.nth(2).click()
  assert.equal(await hits.nth(2).getAttribute('aria-selected'),'true')
  assert.equal(await page.evaluate(()=>window.calls.length),count)
  await page.keyboard.press('ArrowUp')
  assert.equal(await hits.nth(1).getAttribute('aria-selected'),'true')
  await page.keyboard.press('ArrowDown')
  await match.first().waitFor()
  await shot('contents')
  await textBox.fill('self:render')
  await hits.first().filter({hasText:'self:render'}).waitFor()
  await hits.first().dblclick()
  await page.waitForFunction(()=>window.ws.file==='demo/demo.lua' && window.ws.caret?.row===4 && !window.ws.jump)
  await page.keyboard.press('Meta+Shift+f')
  await textBox.fill('farAway')
  await hits.nth(1).waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>window.ws.file==='long-panel.lua' && window.ws.caret?.row===1503 && !window.ws.jump)
  await row(1504,'.mt-native').waitFor()
  await clickAt(1504,'farAway')
  await page.keyboard.press('Meta+Enter')
  await page.locator('.mt-refs').waitFor()
  await checkPeek(1504)
  await shot('last-row')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>window.ws.caret?.row===1 && !window.ws.jump)
  await page.keyboard.press('Meta+p')
  await fileBox.fill('demo/demo.lua')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>window.ws.file==='demo/demo.lua' && !window.ws.jump)
  assert.equal(await page.evaluate(()=>window.searchKeys),0)
  traffic.length=0
  log('keyboard and mouse quick-open, progressive search preview, distant reveal and final-row peek ok')
  log('native Diff to empty explorer ok')
  await page.evaluate(()=>{
    const {props,show}=window.testHost
    Object.assign(props,{relativePath:'demo/demo.lua',revealRequestId:props.revealRequestId+1})
    show()
  })
  await assertPanel()
  assert.deepEqual(await page.evaluate(()=>window.guardStatus),
    {threadKey:'local:sample',read:false,write:false,model:false,busy:false,pending:false})
  await row(2,'.mt-native').waitFor()
  await shot('reader')
  assert.equal(await row(2,'.mt-native').textContent(),'local level = 12')
  const key=ch=>page.keyboard.press('Meta+'+ch)
  async function sym(n,word,scope='.mt-native',end=false,target=page){
    const line=target.locator('.mt-space '+scope+' [data-line="'+n+'"]').first()
    // The virtualizer paints plain text before its highlighter replaces
    // the tokens. Measure character bounds only after the row has settled.
    if(!end) await line.evaluate(async node=>{
      let last,stable=0
      for(let i=0;i<24 && node.isConnected && stable<4;i++){
        await new Promise(r=>requestAnimationFrame(r))
        const box=node.getBoundingClientRect()
        const value=[node.innerHTML,box.x,box.y,box.width].join('|')
        stable=value===last ? stable+1 : 0
        last=value
      }
    })
    const point=await line.evaluate((el,{word,end})=>{
      const at=el.textContent.indexOf(word)
      if (at<0) throw Error('missing '+word+' on '+el.textContent)
      let target=at+(end?word.length-1:0),walk=document.createTreeWalker(el,4),node
      while(node=walk.nextNode()){
        if(target<node.length) {
          const r=document.createRange()
          r.setStart(node,target)
          r.setEnd(node,target+1)
          const box=r.getBoundingClientRect()
          return {x:box.x+box.width*(end?.8:.45),y:box.y+box.height*.52}
        }
        target-=node.length
      }
      throw Error('unknown code offset')
    },{word,end})
    return point
  }
  async function checkPeek(n) {
    await page.waitForFunction(n=>{
      const dock=document.querySelector('.mt-refs')
      const line=document.querySelector('.mt-native diffs-container')?.shadowRoot.querySelector('[data-line="'+n+'"]')
      return dock?.offsetHeight>142 && line && Math.abs(dock.getBoundingClientRect().top-line.getBoundingClientRect().bottom)<2
    },n)
    assert.equal(await page.locator('.mt-refs .mt-results').evaluate(el=>el===document.activeElement),true)
  }
  async function clickAt(n,word,cmd=false){
    const {x,y}=await sym(n,word)
    if (cmd) await page.keyboard.down('Meta')
    await page.mouse.click(x,y)
    if (cmd) await page.keyboard.up('Meta')
  }
  async function drag(n,word,scope='.mt-native',cmd=false,target=page){
    const a=await sym(n,word,scope,false,target)
    const b=await sym(n,word,scope,true,target)
    await target.mouse.move(a.x,a.y)
    if(cmd) await target.keyboard.down('Meta')
    await target.mouse.down()
    await target.mouse.move(b.x,b.y,{steps:9})
    await target.mouse.up()
    if(cmd) await target.keyboard.up('Meta')
  }
  const waitCall=line=>page.waitForFunction(n=>window.calls.at(-1)?.line===n,line)
  if (!process.env.ONLY_EDITOR) {
  assert.deepEqual(traffic,[])
  await page.locator('#test-toolbar a').first().click()
  await page.waitForFunction(()=>window.ws.caret?.row===4 && window.ws.caret.col===7 && !window.ws.jump)
  await page.evaluate(()=>{window.bar.unmount();window.calls.length=0})
  assert.equal(await button('项目搜索').count(),0)
  assert.equal(await page.evaluate(()=>window.searchKeys),0)
  log('sidebar launcher, registered project scope, native link line and column ok')
  await clickAt(2,'level')
  await key('Enter')
  const refs=page.locator('.mt-location')
  await refs.first().waitFor()
  assert.equal(await refs.count(),2)
  await checkPeek(2)
  const resize=page.locator('.mt-refs .mt-grip')
  const before=await resize.boundingBox()
  await page.mouse.move(before.x+20,before.y+3)
  await page.mouse.down()
  await page.mouse.move(before.x+20,before.y-64,{steps:4})
  assert.equal(Math.round((await resize.boundingBox()).y),Math.round(before.y))
  await page.mouse.move(before.x+20,before.y+83,{steps:4})
  await page.mouse.up()
  assert.ok((await resize.boundingBox()).y>=before.y+75)
  await checkPeek(2)
  await page.keyboard.press('ArrowDown')
  await page.locator('.mt-refs .mt-match .mt-ln').filter({hasText:/^10$/}).waitFor()
  assert.equal(await refs.nth(1).locator('mark').evaluate(mark=>mark.previousSibling.textContent),'return self.levelCount + ')
  assert.equal(await page.locator('.mt-refs .mt-match mark').innerText(),'level')
  assert.ok(await page.locator('.mt-refs .mt-syn-keyword').count()>0)
  await page.keyboard.press('ArrowUp')
  assert.equal(await refs.first().getAttribute('aria-selected'),'true')
  await refs.nth(1).click()
  assert.equal(await page.evaluate(()=>window.calls.length),0)
  await page.locator('.mt-match').getByText('10',{exact:true}).waitFor()
  await shot('peek')
  await refs.nth(1).dblclick()
  await waitCall(10)
  await page.locator('.mt-dock').waitFor({state:'hidden'})
  await button('返回上一个代码位置').click()
  await waitCall(2)
  await clickAt(5,'render',true)
  await waitCall(9)
  assert.deepEqual(traffic,[])
  const highlighted=()=>page.evaluate(()=>{
    const c=window.ws
    const shadow=c.native.querySelector('diffs-container').shadowRoot
    return shadow.querySelectorAll('['+c.revealAttribute+']').length
  })
  await page.waitForFunction(()=>!window.ws.jump && window.ws.revealAttribute)
  assert.ok(await highlighted()>0)
  await clickAt(2,'level')
  assert.equal(await highlighted(),0)
  await page.evaluate(()=>window.testHost.show())
  assert.equal(await highlighted(),0)
  const hover=await sym(5,'render')
  await page.mouse.move(hover.x,hover.y)
  await page.locator('.mt-tip').waitFor()
  assert.match(await page.locator('.mt-tip').innerText(),/Show current level/)
  assert.deepEqual(traffic,[])
  await clickAt(9,'render')
  await key('Enter')
  await refs.first().waitFor()
  await page.waitForFunction(()=>!document.querySelector('.mt-dock')?.innerText.includes('正在检索'))
  await refs.first().click()
  await page.keyboard.press('Enter')
  await waitCall(5)
  await page.locator('.mt-dock').waitFor({state:'hidden'})
  assert.equal(traffic.filter(s=>s.endsWith('resolve')).length,1)
  log('local navigation, cached hover, reference preview, double-click, Enter and back ok')
  await clickAt(2,'level')
  await key('f')
  await page.locator('.mt-native [data-search-panel] input').first().waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.mt-native [data-search-panel] input').first().waitFor({state:'hidden'})
  await drag(2,'level','.mt-native',true)
  await page.getByRole('button',{name:'Quote selection in composer'}).waitFor()
  if (!electron) await shot('source-quote')
  const quotes=()=>page.evaluate(()=>window.quotes)
  await page.getByRole('button',{name:'Quote selection in composer'}).click()
  const sourceQuote=(await quotes()).at(-1)
  assert.equal(sourceQuote.target.threadId,'sample')
  assert.equal(sourceQuote.comment.diff,'level')
  assert.equal(sourceQuote.comment.rangeLabel,'L2')
  assert.match(sourceQuote.comment.text,/工作树/)
  assert.equal(await page.evaluate(()=>window.calls.length),4)
  await clickAt(12,'loadOtherFile',true)
  await page.waitForFunction(()=>window.calls.at(-1)?.path==='demo/tools.lua')
  await waitCall(2)
  await page.waitForFunction(()=>window.ws?.caret?.file==='demo/tools.lua')
  assert.equal(await row(2,'.mt-native').textContent(),'function loadOtherFile()')
  await button('返回上一个代码位置').click()
  await waitCall(12)
  await page.waitForFunction(()=>window.ws?.caret?.file==='demo/demo.lua'&&window.ws.caret.row===11)
  assert.equal(await row(12,'.mt-native').textContent(),'loadOtherFile()')
  log('real rg to sibling and back to caller ok')
  await button('Lua Pinpoint 设置').click()
  await page.locator('.mt-form textarea').waitFor()
  await button('预览当前符号 · 不调用模型').click()
  await page.locator('.mt-form .mt-info').waitFor()
  await page.locator('.mt-form textarea').fill('[{"symbols":["render"],"prompt":"Project convention."}]')
  await button('保存设置').click()
  await page.locator('.mt-dialog').waitFor({state:'hidden'})
  log('read-only Cmd+F, native drag quote, project settings ok')
  await page.evaluate(()=>document.getSelection().removeAllRanges())
  await button('提交历史').click()
  await page.locator('.mt-diff-scroll [data-line]').first().waitFor()
  await shot('history')
  assert.equal(await button('Revert').count(),0)
  assert.equal(await page.locator('.mt-repo').evaluate(e=>e.nextElementSibling.classList.contains('mt-branch')),true)
  await page.locator('.mt-graph').first().waitFor()
  const oldSide='.mt-diff [data-deletions]'
  const newSide='.mt-diff [data-additions]'
  await row(2,oldSide).waitFor()
  await row(2,newSide).waitFor()
  await page.waitForTimeout(250)
  await shot('history-ready')
  const commits=page.locator('.mt-vlist[aria-label="提交列表"] .mt-row')
  let event=0
  const activity=()=>page.evaluate(n=>{
    window.testHost.props.workspaceMutationId=JSON.stringify(['command',n])
    window.testHost.show()
  },++event)
  const contentReads=from=>traffic.slice(from).filter(p=>['/v1/history','/v1/changes','/v1/file'].includes(p))
  const quietCheck=async local=>{
    const start=traffic.length
    const viewer=await page.locator('.mt-diff-scroll').elementHandle()
    const checked=page.waitForResponse(res=>res.url()===endpoint+'/v1/state' && res.request().method()==='POST')
    await activity()
    await activity()
    await checked
    await page.waitForTimeout(180)
    assert.equal(await viewer.evaluate(node=>node===document.querySelector('.mt-diff-scroll')),true)
    await viewer.dispose()
    if (local && process.platform!=='darwin') return
    assert.deepEqual(contentReads(start),[])
  }
  await quietCheck(false)
  const saved=traffic.length
  await button('代码').click()
  await button('提交历史').click()
  await row(2,newSide).waitFor()
  assert.deepEqual(contentReads(saved),[])
  await commits.nth(1).locator('.mt-node').click({button:'right'})
  const menu=page.getByRole('menu',{name:'提交操作'})
  await menu.waitFor()
  assert.deepEqual(await menu.getByRole('menuitem').evaluateAll(items=>items.map(i=>i.getAttribute('aria-label'))),
    ['Cherry-pick','Revert','Drop','Reset'])
  assert.equal(await commits.nth(1).getAttribute('aria-selected'),'true')
  assert.ok((await menu.innerText()).includes(g('rev-parse','HEAD^').slice(0,8)))
  await shot('node-menu')
  await page.locator('.mt-diff-scroll').waitFor()
  await quietCheck(false)
  assert.equal(await menu.isVisible(),true)
  await page.keyboard.press('Escape')
  await menu.waitFor({state:'hidden'})
  const list=page.getByRole('listbox',{name:'提交列表'})
  for (const action of ['Cherry-pick','Revert']) {
    await list.focus()
    await page.keyboard.press('Shift+F10')
    await menu.waitFor()
    if (action==='Revert') await page.keyboard.press('ArrowDown')
    assert.equal(await menu.locator(':focus').getAttribute('aria-label'),action)
    await page.keyboard.press('Enter')
    await page.locator('.mt-dialog').waitFor()
    const dialog=await page.locator('.mt-dialog').innerText()
    assert.ok(dialog.includes(action) && dialog.includes(g('rev-parse','HEAD^')))
    await button('取消').click()
    assert.equal(g('rev-parse','HEAD'),hash)
  }
  await commits.nth(1).click({button:'right'})
  await menu.getByRole('menuitem',{name:'Reset'}).click()
  assert.equal(await page.getByLabel('Reset 方式').inputValue(),'mixed')
  assert.ok((await page.locator('.mt-dialog').innerText()).includes(g('rev-parse','HEAD^')))
  await button('取消').click()
  const beforeReturn=traffic.length
  await commits.first().click()
  await row(2,oldSide).waitFor()
  assert.deepEqual(contentReads(beforeReturn),[])
  await drag(2,'level',oldSide)
  await button('引用到会话').click()
  const q=(await quotes()).at(-1).comment
  assert.equal(q.filePath,'demo/demo.lua')
  assert.equal(q.rangeLabel,'L2')
  assert.equal(q.diff,'level')
  assert.match(q.sectionId,/^workspace-diff:/)
  assert.ok(q.text.includes('左侧')&&q.text.includes(hash)&&q.text.includes(g('rev-parse','HEAD^')))
  await drag(2,'level',newSide,true)
  await button('引用到会话').click()
  assert.ok((await quotes()).at(-1).comment.text.includes('右侧'))
  await page.evaluate(()=>document.getSelection().removeAllRanges())
  await page.locator('#test-host').evaluate(host=>{host.style.width='436px';host.style.height='606px';window.testHost.show()})
  await shot('narrow')
  await page.locator('#test-host').evaluate(host=>{host.style.width='840px';host.style.height='850px';window.testHost.show()})
  await button('差异内查找 ⌘ F').click()
  await page.locator('.mt-diff [data-search-panel] input').first().waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.mt-diff [data-search-panel] input').first().waitFor({state:'hidden'})
  const fileRows=page.locator('.mt-vlist[aria-label="变更文件"] .mt-row')
  await fileRows.first().dblclick()
  await page.locator('.mt-space[data-view=pinned]').waitFor()
  const tabs=page.locator('[data-right-panel-tab-list] .mt-history-tab [role=tab]')
  await tabs.first().waitFor()
  assert.equal(await page.locator('.mt-tabs,.mt-diff .mt-codepath').count(),0)
  assert.equal(await button('返回提交历史').count(),0)
  assert.equal(await tabs.count(),1)
  await row(2,newSide).waitFor()
  await shot('pinned')
  const native=page.locator('[data-right-panel-tab-list]').getByText('demo.lua',{exact:true}).first()
  const pinRect=await tabs.first().boundingBox(),nativeRect=await native.boundingBox()
  assert.ok(Math.abs(pinRect.y+pinRect.height/2-nativeRect.y-nativeRect.height/2)<3)
  await key('p')
  await fileBox.waitFor()
  await page.keyboard.press('Escape')
  await key('Shift+f')
  await textBox.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(()=>window.searchKeys),0)
  await native.click()
  await page.locator('.mt-space[data-view=code]').waitFor()
  await tabs.first().click()
  await page.locator('.mt-space[data-view=pinned]').waitFor()
  await button('提交历史').click()
  await commits.nth(1).click()
  await fileRows.first().dblclick()
  assert.equal(await tabs.count(),2)
  await tabs.first().click()
  await page.waitForFunction(hash=>document.querySelector('.mt-diff').dataset.identity.includes(hash),hash)
  await row(2,newSide).waitFor()
  assert.match(await row(2,newSide).textContent(),/= 8/)
  await button('提交历史').click()
  await commits.first().click()
  await fileRows.first().dblclick()
  assert.equal(await tabs.count(),2)
  await page.getByRole('button',{name:'关闭 demo.lua · '+hash.slice(0,7)}).click()
  await button('提交历史').click()
  await commits.first().waitFor()
  assert.equal(await tabs.count(),1)
  log('side-specific quotes, split search, pin, dedupe and immutable history ok')
  await button('本地变更').click()
  await row(2,newSide).waitFor()
  assert.match(await row(2,newSide).textContent(),/= 12/)
  await quietCheck(true)
  const warm=traffic.length
  await button('代码').click()
  await button('本地变更').click()
  await row(2,newSide).waitFor()
  assert.deepEqual(contentReads(warm),[])
  file('demo.lua',after.replace('level = 12','level = 17'))
  await activity()
  await row(2,newSide).filter({hasText:'= 17'}).waitFor()
  file('demo.lua',after)
  await button('刷新当前仓库').click()
  await row(2,newSide).filter({hasText:'= 12'}).waitFor()
  log('quiet probes, warm reopens, same-stat edits, explicit refresh and menu continuity ok')
  await drag(2,'level',newSide)
  await button('引用到会话').click()
  assert.match((await quotes()).at(-1).comment.text,/版本 工作区/)
  await button('Push').click()
  await page.locator('.mt-dialog').waitFor()
  assert.equal(await page.getByLabel('本地分支',{exact:true}).inputValue(),'refs/heads/local-main')
  assert.equal(await page.getByLabel('远端分支',{exact:true}).inputValue(),'feature/live')
  await button('核对来源与目标').click()
  await button('确认执行').waitFor()
  await shot('push')
  const info=await page.locator('.mt-dialog').innerText()
  assert.match(info,/本地和远端分支名称不同/)
  assert.ok(info.includes('refs/heads/local-main') && info.includes('refs/heads/feature/live') && info.includes(hash))
  await button('重新选择').click()
  assert.equal(await button('确认执行').count(),0)
  await button('核对来源与目标').click()
  await button('确认执行').click()
  await page.locator('.mt-dialog').waitFor({state:'hidden'})
  assert.equal(g('rev-parse','origin/feature/live'),hash)
  assert.equal(g('branch','--show-current'),'local-main')
  log('local live compare and explicit two-phase push to disposable remote ok')
  await button('提交历史').click()
  await commits.first().waitFor()
  await page.getByLabel('搜索提交',{exact:true}).fill('first panel')
  await page.waitForFunction(()=>document.querySelectorAll('.mt-vlist[aria-label="提交列表"] .mt-row').length===1)
  assert.match(await commits.first().textContent(),/first panel/)
  await button('local-main').click()
  assert.equal(await page.locator('.mt-branches .mt-active').first().innerText(),'当前')
  assert.doesNotMatch(await page.locator('.mt-dialog').innerText(),/检出|当前与上游|当前分支和远端更新/)
  await button('远程').click()
  await page.locator('.mt-branches .mt-row').first().click()
  await button('浏览提交').click()
  assert.equal(g('branch','--show-current'),'local-main')
  await commits.first().waitFor()
  await page.evaluate(()=>window.task=true)
  await button('Fetch').click()
  await button('核对来源与目标').click()
  await page.locator('.mt-dialog .mt-issue').waitFor()
  assert.match(await page.locator('.mt-dialog .mt-issue').innerText(),/任务/)
  await button('取消').click()
  await page.evaluate(()=>window.task=false)
  log('history search, remote browsing and running task guard ok')
  await button('Push').click()
  await button('核对来源与目标').click()
  await button('确认执行').waitFor()
  await page.locator('.mt-repo').selectOption(siblingRepo)
  await page.locator('.mt-dialog').waitFor({state:'hidden'})
  await commits.first().filter({hasText:'other repository'}).waitFor()
  await row(1,newSide).waitFor()
  assert.match(await row(1,newSide).textContent(),/1000/)
  assert.equal(await button('Push').isDisabled(),true)
  await tabs.first().click()
  assert.equal(await page.evaluate(()=>window.ws.session.repo),name)
  await page.waitForFunction(()=>document.querySelector('.mt-diff .mt-diff-scroll'))
  await row(2,newSide).waitFor()
  assert.match(await row(2,newSide).textContent(),/= 3/)
  log('switching repositories discards confirmation and isolates same-name files and pinned snapshots')
  // Build a real merge with a secondary commit to drop. The entire repo
  // and its recovery branches are part of the disposable test fixture.
  const localGit=(...args)=>git(siblingRepo,...args)
  const save=(file,title)=>{
    put(siblingRepo,file,'-- '+title+'\n')
    localGit('add','.')
    localGit('commit','-qm',title)
    return localGit('rev-parse','HEAD')
  }
  const start=localGit('rev-parse','HEAD')
  localGit('switch','-qc','topic')
  const side=save('side.lua','topic one')
  save('keep.lua','topic two')
  localGit('switch','-q','local-main')
  const main=save('main.lua','independent change')
  localGit('merge','--no-ff','-qm','merge topic','topic')
  const tip=save('latest.lua','latest version')
  await button('提交历史').click()
  await page.locator('.mt-repo').selectOption(siblingRepo)
  await commits.first().filter({hasText:'latest version'}).waitFor()
  await page.locator('.mt-merge').waitFor()
  assert.ok(await page.locator('.mt-graph[data-lane="1"]').count()>0)
  await page.locator('.mt-diff-scroll [data-line]').first().waitFor()
  await shot('merge')
  // Keep an explicitly chosen immutable comparison mounted as HEAD advances.
  await commits.filter({hasText:'independent change'}).click()
  await page.locator('.mt-codepath').filter({hasText:'main.lua'}).waitFor()
  await page.locator('.mt-diff-scroll [data-line]').first().waitFor()
  const activeDiff=await page.locator('.mt-diff-scroll').elementHandle()
  const currentHead=localGit('rev-parse','HEAD')
  localGit('commit','-q','--allow-empty','-m','incoming checkpoint')
  await activity()
  await commits.first().filter({hasText:'incoming checkpoint'}).waitFor()
  assert.equal(await activeDiff.evaluate(d=>d===document.querySelector('.mt-diff-scroll')),true)
  await activeDiff.dispose()
  localGit('reset','--soft',currentHead)
  await activity()
  await commits.first().filter({hasText:'latest version'}).waitFor()
  const action=async (title,op)=>{
    await commits.filter({hasText:title}).click({button:'right'})
    await menu.getByRole('menuitem',{name:op,exact:true}).click()
    await page.locator('.mt-dialog').waitFor()
    await button('核对来源与目标').click()
    await button('确认 '+op).waitFor()
    assert.match(await page.locator('.mt-dialog').innerText(),/backup\/t3-/)
    await shot('confirm-'+op)
    await button('确认 '+op).click()
    await page.locator('.mt-dialog').waitFor({state:'hidden'})
    await page.locator('.mt-git .mt-info').filter({hasText:op+' 完成'}).waitFor()
  }
  await action('topic one','Drop')
  assert.equal(localGit('diff','--name-only',tip,'HEAD'),'side.lua')
  assert.equal(localGit('rev-parse','topic^'),side)
  assert.equal(localGit('rev-parse','HEAD^^1'),main)
  assert.equal(localGit('branch','--list','backup/t3-drop-*').split('\n').length,1)
  await action('other repository','Reset')
  assert.equal(localGit('rev-parse','HEAD'),start)
  assert.equal(localGit('diff','--cached','--name-only'),'')
  assert.ok(fs.existsSync(siblingRepo+'/latest.lua'))
  assert.match(localGit('branch','--list','backup/t3-reset-*'),/backup\/t3-reset-/)
  log('merge graph and per-node Drop/Reset with recovery references on disposable repository ok')
  await button('代码').click()
  }
  await row(2,'.mt-native').waitFor()
  await clickAt(2,'level')
  await key('/')
  await button('进入编辑').waitFor()
  await button('进入编辑').click()
  await button('编辑中 · 自动保存').waitFor()
  await row(2,'.mt-native').waitFor()
  await page.waitForFunction(()=>!window.ws.jump && window.ws.source.editor.current?.getViewState())
  await clickAt(5,'render')
  const countBefore=await page.evaluate(()=>window.calls.length)
  await key('Enter')
  await page.waitForFunction(count=>window.calls.length>count,countBefore)
  await waitCall(9)
  await page.waitForFunction(()=>!window.ws.jump && window.ws.source.editor.current?.getViewState()?.selections?.[0].start.line===8)
  assert.equal(await page.evaluate(()=>window.ws.current().text),after)
  await clickAt(3,'int')
  await page.waitForFunction(()=>window.ws.source.editor.current?.getViewState()?.selections?.[0].start.line===2)
  await key('/')
  await row(3,'.mt-native').filter({hasText:/--\s*print\(level\)/}).waitFor()
  await shot('editor')
  assert.match(await row(3,'.mt-native').textContent(),/--\s*print\(level\)/)
  await key('/')
  await row(3,'.mt-native').filter({hasText:/^print\(level\)$/}).waitFor()
  assert.equal(await row(3,'.mt-native').textContent(),'print(level)')
  await clickAt(5,'render',true)
  await page.waitForFunction(()=>!window.ws.jump && window.ws.source.editor.current?.getViewState()?.selections?.[0].start.line===8)
  assert.equal(await page.evaluate(()=>window.ws.source.editor.current.getViewState().selections.length),1)
  await drag(2,'level')
  await page.getByRole('button',{name:'Quote selection in composer'}).click()
  const saved=await page.evaluate(()=>window.quotes.at(-1)?.comment)
  assert.equal(saved.diff,'level')
  assert.equal(saved.rangeLabel,'L2')
  assert.equal(await page.evaluate(()=>window.probe.store.getState().getComposerDraft({environmentId:'local',threadId:'other'})?.reviewComments?.length||0),0)
  log('guarded edit, editor Cmd+Enter and native Lua comment toggling ok')
  assert.equal(bad.length,0)
}
try {
  await exercise()
} catch(error) {
  log('traffic',traffic)
  log('body',await page.locator('#test-host').innerText({timeout:800}).catch(()=>'(empty)'))
  await shot('failure').catch(()=>{})
  throw error
} finally {
  await cleanup()
}
