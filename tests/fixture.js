import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, realpathSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { repository } from '../service/common.js'

export function git(cwd,...args) {
  return execFileSync('/usr/bin/git',args,{cwd,stdio:['ignore','pipe','pipe'],encoding:'utf8',
    env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',LC_ALL:'C'}}).trim()
}
export function put(dir,name,body) {
  const full = path.join(dir,name)
  mkdirSync(path.dirname(full),{recursive:true})
  writeFileSync(full,body)
}
export function identity(cwd) {
  for (const [key,value] of Object.entries({'user.name':'Test Reader','user.email':'test@invalid.test','commit.gpgsign':'false','core.hooksPath':'/dev/null'})) git(cwd,'config',key,value)
}
export const registration = dir => {
  const [gitDir,common] = git(dir,'rev-parse','--path-format=absolute','--git-dir','--git-common-dir').split('\n')
  return {path:dir,gitDir,common}
}
export async function fixture(t, empty = false) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(),'t3-fixture-')))
  t.after(() => rmSync(dir,{force:true,recursive:true}))
  const root = path.join(dir,'project')
  const name = path.join(root,'demo')
  const remote = path.join(dir,'remote.git')
  const peer = path.join(dir,'peer')
  mkdirSync(name,{recursive:true})
  const g = (...a) => git(name,...a)
  const file = (n,body) => put(name,n,body)
  const record = msg => { g('add','-A'); g('commit','-qm',msg); return g('rev-parse','HEAD') }
  g('init','-q','-b','local-main')
  identity(name)
  const entry = {root,repos:[registration(name)]}
  if (!empty) {
    file('demo.lua','local n = 1\nprint(n)\n')
    record('initial')
    git(dir,'init','-q','--bare','-b','feature/live',remote)
    g('remote','add','origin',remote)
    g('push','-qu','origin','HEAD:refs/heads/feature/live')
    git(dir,'clone','-q',remote,peer)
    identity(peer)
  }
  const repo = await repository(entry,name)
  return {dir,root,name,remote,peer,entry,repo,g,file,record}
}
