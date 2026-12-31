// No registration file, login item or user service. Keep the timed requests
// on the normal renderer → authenticated loopback → workspace path.
import {createServer} from '../../service/server.js'
import {registration} from '../../tests/fixture.js'
import {execFileSync} from 'node:child_process'
import path from 'node:path'
import {randomBytes} from 'node:crypto'

const token=randomBytes(32).toString('base64url')
if(!process.send) throw Error('Run via scripts/bench/run.mjs')
const root=path.join(process.cwd(),'Orbit')
const environmentId='benchmark'
const workspaces=[{root,repos:[registration(root)]}]
const server=createServer({
  token,workspaces,environmentId,dataDir:path.join(process.cwd(),'data'),
  rg:execFileSync('/usr/bin/which',['rg'],{encoding:'utf8'}).trim(),
  magpieBaseUrl:process.argv.includes('--magpie') ? 'http://127.0.0.1:3425/v1' : 'http://127.0.0.1:1/v1',
  initial:{provider:'magpie',magpieModel:'codex/gpt-6-luna',effort:'medium',timeoutMs:35000},
},{idleMs:120000})
server.listen(0,'127.0.0.1',()=>{
  process.send({token,environmentId,port:server.address().port,workspaces:[{root,repos:[root]}]})
})
process.once('disconnect',()=>{server.close();server.closeAllConnections()})
