// macOS only. Requires an extracted, trusted EmmyLua VSIX, and a clean
// v3cork build, never the live installation. No model calls without --magpie.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {createFixture} from './fixture.mjs'
import {sample} from './meter.mjs'
import {runWorkspace} from './workspace.mjs'
import {put} from '../../tests/fixture.js'

const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const cmd=(bin,args)=>execFileSync(bin,args,{encoding:'utf8'}).trim()
const [, ,build,extension,...options]=process.argv
const model=options.includes('--magpie')
const folder=fs.realpathSync(build)
const emmy=fs.realpathSync(extension)
const manifest=read(path.join(emmy,'package.json'))
assert.ok(options.every(o=>o==='--magpie'), 'Only --magpie is supported')
assert.equal(process.platform,'darwin')
assert.equal(manifest.publisher+'.'+manifest.name,'tangzx.emmylua')
assert.ok(fs.readFileSync(path.join(folder,'plugins/workspace/connection.js'),'utf8').includes('workspaces:[]'),
  'Please pass the output of t3plugins.py build, not your live profile')
const app='/Applications/Visual Studio Code.app'
assert.ok(fs.readFileSync(path.join(app,'Contents/Resources/app/out/mainImpl.js'),'utf8').includes('"hidden-window"'))
const meta={
  machine:cmd('/usr/sbin/sysctl',['-n','machdep.cpu.brand_string']),
  ram:Number(cmd('/usr/sbin/sysctl',['-n','hw.memsize'])),
  os:cmd('/usr/bin/sw_vers',['-productVersion']),node:process.version,
  plugin:read(path.join(folder,'t3-plugins.json')).version,
  fork:cmd('/usr/bin/plutil',['-extract','CFBundleShortVersionString','raw','/Applications/Fork.app/Contents/Info.plist']),
  server:cmd(path.join(emmy,'server/emmylua_ls'),['--version']), model:model?'Magpie / codex/gpt-6-luna / medium':null,
}

function code(dir,root) {
  const profile=path.join(dir,'vscode')
  const extensions=path.join(dir,'extensions')
  fs.mkdirSync(extensions)
  put(profile,'User/settings.json',JSON.stringify({
    'workbench.startupEditor':'none', 'telemetry.telemetryLevel':'off',
    'extensions.autoUpdate':false,'extensions.autoCheckUpdates':false,'update.mode':'none',
    'chat.disableAIFeatures':true,'task.allowAutomaticTasks':'off','git.autofetch':false,
  }))
  // Use VS Code's private test profile, not a replacement macOS home folder.
  // Neither test credential store survives the test window.
  const args=['-n','-g','-j','-W','-a',app,'--env','V3CORK_SAMPLE='+dir,
    '--stdout',path.join(dir,'stdout'),'--stderr',path.join(dir,'stderr'),
    '--args','--hidden-window','--use-mock-keychain','--use-inmemory-secretstorage',
    '--user-data-dir='+profile,'--extensions-dir='+extensions,'--disable-extensions',
    '--disable-workspace-trust','--skip-welcome','--skip-release-notes','--skip-add-to-recently-opened',
    '--disable-updates','--extensionDevelopmentPath='+emmy,
    '--extensionTestsPath='+path.resolve('scripts/bench/emmy.cjs'),root]
  try {
    execFileSync('/usr/bin/open',args,{timeout:120000,env:{PATH:process.env.PATH,HOME:process.env.HOME,
      TMPDIR:process.env.TMPDIR,LANG:'en_US.UTF-8'}})
    return read(path.join(dir,'code.json'))
  } catch(error) {
    const file=path.join(dir,'failure.txt')
    if(fs.existsSync(file)) throw Error(fs.readFileSync(file,'utf8'))
    throw error
  }
}

async function forkApp(dir,root) {
  fs.mkdirSync(path.join(dir,'fork-home'),{mode:0o700})
  const helper=spawn(path.join(dir,'launch-fork'),[dir],{stdio:'inherit'})
  const closed=once(helper,'exit')
  try {
    const pidFile=path.join(dir,'fork.pid')
    for(let i=0;i<100 && !fs.existsSync(pidFile) && helper.exitCode===null;i++) await delay(100)
    const pid=Number(fs.readFileSync(pidFile,'utf8'))
    assert.ok(Number.isInteger(pid) && pid>0)
    await delay(10000)
    const events=fs.readFileSync(path.join(dir,'sample.trace'),'utf8').trim().split('\n').map(JSON.parse)
    assert.ok(events.some(e=>e.event==='def_repo' && e.worktree===root),'Fork did not open the test repository')
    assert.ok(events.some(e=>e.event==='start' && e.argv.includes('status')))
    return await sample(dir,[pid])
  } finally {
    put(dir,'finished','')
    const [exit]=await closed
    assert.equal(exit,0,'Could not run Fork in isolation')
  }
}

const results=[]
const methods={code,fork:forkApp,workspace:dir=>runWorkspace(dir,folder,model)}
const count=Number(process.env.BENCH_ROUNDS ?? 3)
assert.ok(Number.isInteger(count) && count>0 && count<=10)
for(let i=0;i<count;i++) {
  const dir=fs.realpathSync(fs.mkdtempSync('/tmp/v3cork-sample-'))
  try {
    cmd('/usr/bin/cc',['-Os','scripts/bench/footprint.c','-o',path.join(dir,'meter')])
    cmd('/usr/bin/swiftc',['-O','scripts/bench/fork.swift','-o',path.join(dir,'launch-fork')])
    const {root,...fixture}=createFixture(dir)
    const data={fixture}
    const order=Object.keys(methods)
    for(const key of [...order.slice(i%3),...order.slice(0,i%3)]) {
      console.error('Round',i+1,key)
      data[key]=await methods[key](dir,root)
    }
    results.push(data)
    console.error('Completed',i+1)
  } finally {
    fs.rmSync(dir,{recursive:true,force:true})
  }
}
console.log(JSON.stringify({meta,results},null,2))
