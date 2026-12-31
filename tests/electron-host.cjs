// Launch with a standalone Electron distribution only. The test profile,
// project data, protocol, and windows all belong to this short-lived process.
process.on('uncaughtException',error=>{ console.error(error);process.exit(1) })
const {app,BrowserWindow,net,protocol,session}=require('electron')
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {root,folder,endpoint}=JSON.parse(process.env.MY_T3_FIXTURE)
const source=path.join(root,'modules')
const profile=path.join(root,'profile')
fs.mkdirSync(profile,{recursive:true})
app.setPath('userData',profile)
protocol.registerSchemesAsPrivileged([{scheme:'t3code',privileges:{standard:true,secure:true,supportFetchAPI:true,
  corsEnabled:true,stream:true,codeCache:true}}])
const hidden={width:1120,height:870,show:false,focusable:false,skipTaskbar:true,
  webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}}

app.whenReady().then(()=>{
  if (process.platform==='darwin') app.setActivationPolicy('prohibited')
  const main=new BrowserWindow(hidden)
  const test=session.defaultSession
  test.protocol.handle('t3code',request=>{
    const url=new URL(request.url)
    if (url.host!=='app') return new Response(null,{status:403})
    const rel=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname)
    for (const base of [source,folder]) {
      const p=path.resolve(base,'.'+rel)
      if (p.startsWith(base+'/') && fs.existsSync(p) && fs.statSync(p).isFile()) return net.fetch(pathToFileURL(p).href)
    }
    return new Response(null,{status:404})
  })
  // This fixture may talk only to the temporary test service.
  const external={urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']}
  test.webRequest.onBeforeRequest(external,(details,done)=>{
    done({cancel:new URL(details.url).origin!==endpoint})
  })
  test.webRequest.onBeforeSendHeaders(external,(details,done)=>{
    const headers=details.requestHeaders
    if(details.webContentsId===main.webContents.id &&
        Object.entries(headers).some(([name,v])=>name.toLowerCase()==='origin' && v==='t3code://app')) {
      for(const name of Object.keys(headers)) if (/^(origin$|sec-fetch-)/i.test(name)) delete headers[name]
    }
    done({requestHeaders:headers})
  })
  main.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  main.on('closed',()=>app.quit())
  main.loadURL('about:blank')
}).catch(err=>{console.error(err);app.exit(1)})
