import path from 'node:path'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {git,identity,put} from '../../tests/fixture.js'

// All inputs are generated locally. There is no remote or user project.
export function createFixture(dir,count=10000) {
  const root=path.join(dir,'Orbit')
  fs.mkdirSync(root)
  git(root,'init','-q','-b','main')
  identity(root)
  let lines=0,bytes=0
  function add(name,body) {
    put(root,name,body)
    bytes+=Buffer.byteLength(body)
    lines+=body.split('\n').length-1
  }
  add('Main.lua','local orbit = require("Orbit")\nlocal laps = orbit:clampOrbitLaps(13)\nreturn laps\n')
  add('Orbit.lua','local Orbit = {}\nfunction Orbit:clampOrbitLaps(value)\n    return math.min(12, value)\nend\nreturn Orbit\n')
  for (let i=0;i<count-2;i++) {
    const name='Gauge'+i
    let text='local '+name+' = { scale = '+(1+i%16)+' }\n'
    for (const action of ['rotate','raise','accelerate','slow','fade','reset']) {
      text+=[
        '', 'function '+name+':'+action+'(value, dt)', '    local delta = self.scale * dt',
        '    local result = value + delta','    return math.max(0, result)','end','',
      ].join('\n')
    }
    add('sector'+Math.floor(i/100)+'/'+name+'.lua',text+'return '+name+'\n')
  }
  git(root,'add','.')
  git(root,'commit','-qm','Initialize gauges')
  const changes=[]
  for(let i=1;i<200;i++) {
    const text='Checkpoint '+i+'\n'
    changes.push('commit refs/heads/main','committer Demo <demo@example.org> '+(1700000000+i)+' +0000',
      'data '+text.length,text.trim(),...(i===1?['from refs/heads/main^0']:[]),
      'M 100644 inline notes.txt','data '+text.length,text.trim(),'')
  }
  const input=changes.join('\n')+'\n'
  execFileSync('/usr/bin/git',['fast-import','--quiet'],{cwd:root,input,
    env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}})
  git(root,'restore','--staged','--worktree','--source=HEAD','--','notes.txt')
  put(root,'notes.txt','Checkpoint 200\n')
  if(git(root,'rev-list','--count','HEAD')!=='200' || git(root,'status','--porcelain')!=='M notes.txt')
    throw Error('Unexpected synthetic repository state')
  return {root,files:count,lines,bytes,commits:200}
}
