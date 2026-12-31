// Optional. Never search the caller's checkout. Send only this synthetic, non-private fixture.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, realpath } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { luaService } from '../service/lua.js'

if (!process.env.MY_T3_MAGPIE_MODEL) throw new Error('Set MY_T3_MAGPIE_MODEL to explicitly run this live test.')
const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'test-lua-')))
const dir=path.join(root,'demo')
await mkdir(dir)
const source='local view = getUiController()\nview:showCard(8)\n'
const names=['Screen','Catalog']
for (const name of names) await writeFile(path.join(dir,name+'.lua'),'--- Show card\nfunction '+name+':showCard(id)\n  print(id)\nend\n')
await writeFile(path.join(dir,'App.lua'),source)
const entry = {root,repos:[],luaRoots:[dir],initial:{
  provider:'magpie',magpieModel:process.env.MY_T3_MAGPIE_MODEL,
  projectSemantics:[{symbols:['showCard'],context:['getUiController'],prompt:'getUiController returns an instance of Screen. Catalog is unrelated.'}]
}}
const config={environmentId:'sample',workspaces:[entry],dataDir:path.join(root,'private'),
  rg:execFileSync('/usr/bin/which',['rg'],{encoding:'utf8'}).trim()}
let app=luaService(config)
const signal=new AbortController().signal
const req={file:'demo/App.lua',offset:source.indexOf('showCard'),source}
try {
  const preview=await app.request(entry,'preview',req,signal)
  assert.equal(preview.matches.length,1)
  for (const expected of ['miss','memory','disk']) {
    const start=performance.now()
    const answer=await app.request(entry,'resolve',req,signal)
    const elapsed=performance.now()-start
    console.log(expected,{ms:+elapsed.toFixed(2), modelMs:answer.modelMs, decision:answer.decision,
      choices:answer.total,selected:answer.locations[0]?.file,cache:answer.cache,sent:answer.sent})
    assert.equal(answer.locations[0]?.file,'demo/Screen.lua')
    assert.equal(answer.cache,expected)
    if (expected==='memory') {app.close();app=luaService(config)}
  }
} finally {
  app.close()
  await rm(root,{force:true,recursive:true})
}
