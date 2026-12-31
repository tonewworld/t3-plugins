import fs from 'node:fs'
import path from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {put} from '../../tests/fixture.js'
import {sample} from './meter.mjs'

// Mirrors tests/workspace-smoke.mjs. Only the desktop file read and data
// ordinarily supplied by a signed-in T3 session are replaced in this profile.
function prepare(dir,folder,connection) {
  const write=(file,src)=>put(dir,'modules/'+file,src)
  const rewrite=(name,callback)=>{
    const file='assets/'+fs.readdirSync(path.join(folder,'assets')).find(n=>n.startsWith(name+'-') && n.endsWith('.js'))
    const js=fs.readFileSync(path.join(folder,file),'utf8')
    const modified=callback(js)
    assert.notEqual(modified,js)
    write(file,modified)
  }
  rewrite('main',src=>src+'\nwindow.lib={R:Z,DOM:E6,I18n:fu,Registry:rl};')
  rewrite('FilePreviewPanel',src=>{
    const read='ot=zt(o,me),{canReadFiles:lt}=ot,myCanEdit=P(o,de)'
    const file='q=or(o,s,z,p===void 0&&z!==null,me)'
    assert.ok(src.includes(read) && src.includes(file))
    return src.replace(read,'ot={canReadFiles:true,isPending:false},{canReadFiles:lt}=ot,myCanEdit=true')
      .replace(file,'q=window.benchRead(z)')
  })
  write('plugins/workspace/connection.js','export default '+JSON.stringify(connection))
}

export async function runWorkspace(dir,folder,model) {
  const {_electron}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
  const electron=process.env.WORKSPACE_ELECTRON
  assert.equal(path.basename(electron),'Electron','Use a standalone Electron runtime')
  const env={HOME:dir,PATH:process.env.PATH,LANG:'en_US.UTF-8',TMPDIR:dir,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}
  const service=fork(new URL('./service.mjs',import.meta.url),model?['--magpie']:[],{cwd:dir,env,execArgv:[]})
  let browser
  try {
    const [connection]=await once(service,'message',{signal:AbortSignal.timeout(12000)})
    const {root}=connection.workspaces[0]
    const endpoint='http://127.0.0.1:'+connection.port
    prepare(dir,folder,connection)
    browser=await _electron.launch({executablePath:electron,
      args:['--use-mock-keychain',path.resolve('tests/electron-host.cjs')],
      env:{...env,MY_T3_FIXTURE:JSON.stringify({root:dir,folder,endpoint})},timeout:20000})
    const page=await browser.firstWindow()
    const pid=browser.process().pid
    await page.routeWebSocket(/.*/, ws=>ws.close())
    await page.addInitScript(()=>{
      window.desktopBridge={getUpdateState:async()=>{delete window.desktopBridge;return {currentVersion:'0.1.18'}}}
    })
    await page.goto('t3code://app/')
    await page.waitForFunction(()=>!!window.lib)
    const data={electron:await browser.evaluate(()=>process.versions.electron)}
    await delay(5000)
    data.before=await sample(dir,[pid])
    const source=fs.readFileSync(path.join(root,'Main.lua'),'utf8')
    const target=fs.readFileSync(path.join(root,'Orbit.lua'),'utf8')
    await page.evaluate(async ({root,source,environmentId})=>{
      const {R,DOM,I18n,Registry}=window.lib
      const {default:Tab}=await import('/assets/FilePreviewPanel-DbRTZirl.js')
      const host=document.createElement('section')
      host.style.cssText='position:fixed;display:flex;flex-direction:column;inset:0;z-index:10;background:white;overflow:hidden'
      document.body.append(host)
      const file={data:{path:'Main.lua',contents:source,truncated:false,byteLength:source.length},error:null,isPending:false}
      window.benchRead=()=>file
      const threadRef={environmentId,threadId:'sample'}
      const props={environmentId,threadRef,cwd:root,projectName:'Orbit',projectId:'sample',
        keybindings:[],availableEditors:[],composerDraftTarget:threadRef,openInShortcutEnabled:true,
        relativePath:'Main.lua',revealLine:2,revealRequestId:1,workspaceMutationId:'v1',
        keptDocumentPaths:[],selectedFilePending:false,myPending:new Set(),
        onPendingChange:()=>{},onOpenFile:()=>{},
        myGuard:()=>({threadKey:'sample',read:true,write:true,model:true,busy:false,pending:false})}
      const h=R.createElement
      DOM.createRoot(host).render(h(I18n,null,h(Registry,null,h(Tab,props))))
      const {client}=await import('/plugins/workspace/ui.js')
      window.benchCall=client(root,environmentId,props.myGuard)
    },{root,source,environmentId:connection.environmentId})
    await page.locator('.mt-native [data-line="2"]').first().waitFor()
    const open=async name=>page.locator('.mt-nav').getByRole('button',{name,exact:true}).click()
    await open('本地变更')
    await page.locator('.mt-diff-scroll [data-line]').first().waitFor()
    await open('提交历史')
    await page.locator('.mt-vlist[aria-label="提交列表"] .mt-row').first().waitFor()
    await page.locator('.mt-diff-scroll [data-line]').first().waitFor()
    await open('代码')
    const result=await page.evaluate(async ({source,target,model})=>{
      const output={}
      const timed=async (key,operation,input,check,n=11)=>{
        const times=output[key]=[]
        for(let i=0;i<n;i++) {
          const start=performance.now()
          const answer=await window.benchCall(operation,input,new AbortController().signal)
          times.push(performance.now()-start)
          if(!check(answer,i)) throw Error('Incorrect result for '+key+' on attempt '+i)
        }
      }
      const request=(file,source)=>({file,source,offset:source.indexOf('clampOrbitLaps')})
      const hit=(file,mode,decision)=>({locations,cache,decision:got,mode:actual,sent},i)=>
        actual===mode && locations.length===1 && locations[0].file===file && locations[0].row===1 &&
        (i===0 ? cache==='miss' && got===decision : cache==='memory' && sent===0)
      await timed('definition','lua/resolve',request('Main.lua',source),hit('Orbit.lua','definition','local'))
      if(model) await timed('references','lua/resolve',request('Orbit.lua',target),hit('Main.lua','references','model'))
      await timed('files','search',{kind:'file',query:'Orbit.lua'},a=>a.matches[0]?.file==='Orbit.lua')
      await timed('text','search',{kind:'text',query:'clampOrbitLaps'},a=>a.matches.length===2 && !a.limited,3)
      return output
    },{source,target,model})
    await delay(5000)
    data.after=await sample(dir,[pid,service.pid])
    return {...data,...result}
  } finally {
    if (service.connected) service.disconnect()
    await browser?.close()
  }
}
