import path from 'node:path'
import { watch } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { nonce } from './common.js'

// A desktop activity event is only a hint. Use a native macOS directory
// stream to decide if that hint warrants a diff. No recursive directory walk,
// retained file contents, polling or Git commands from the event callback.
export function worktreeVersions({listen=watch,now=Date.now,limit=4}={}) {
  const entries=new Map()
  const remove=entry=>{
    if (entries.get(entry.name)!==entry) return
    entries.delete(entry.name)
    entry.watcher?.close()
    clearTimeout(entry.timer)
  }
  function stream(name) {
    let entry=entries.get(name)
    if (!entry) {
      // Recursive fs.watch is native on macOS. Avoid per-directory watchers
      // on systems where a recursive subscription walks the entire checkout.
      if (listen===watch && process.platform!=='darwin') return
      entry={name,paths:new Set(),token:nonce(),until:now()+60000}
      const changed=(_,file)=>{
        if (entry.dirty) return
        if (!file || file.includes('\ufffd') || file==='.git/info/exclude' ||
            path.basename(file)==='.gitignore' || entry.paths.size>=256) {
          entry.dirty=true
          entry.paths.clear()
        } else if (file!=='.git' && !file.startsWith('.git/')) entry.paths.add(file)
      }
      try {
        entry.watcher=listen(name,{recursive:true,persistent:false},changed)
        entry.watcher.on('error',()=>remove(entry))
      } catch { return }
      if (entries.size>=limit) remove(entries.values().next().value)
    }
    entries.delete(name)
    entries.set(name,entry)
    clearTimeout(entry.timer)
    entry.timer=setTimeout(()=>remove(entry),120_000)
    entry.timer.unref()
    return entry
  }

  async function version(repo) {
    const entry=stream(repo.name)
    if (!entry) return nonce()
    // Linked worktrees can have an index outside the directory stream.
    let index
    try {
      const s=await lstat(path.join(repo.gitDir,'index'),{bigint:true})
      index=[s.ino,s.ctimeNs,s.size].join('/')
    } catch (e) {
      if (e.code!=='ENOENT') return nonce()
      index='empty'
    }
    // Coalesce concurrent checks. Only drop a batch after checking all of it.
    // Events received while Git runs belong to the next check.
    while (entry.check) await entry.check
    let dirty=entry.dirty || entry.index!==index || now()>=entry.until
    entry.index=index
    entry.dirty=false
    const paths=entry.paths
    entry.paths=new Set()
    if (!dirty && paths.size) {
      entry.check=(async()=>{
        // check-ignore rejects Git's global --literal-pathspecs option. Use
        // NUL-terminated, ./-prefixed paths so names cannot be flags or magic.
        const input=[...paths].map(file=>'./'+file+'\0').join('')
        const {text}=await repo.git(['--no-literal-pathspecs','check-ignore','-z','--stdin'],
          {input,allow:[1]})
        return text!==input
      })().catch(()=>true)
      dirty=await entry.check
      entry.check=null
    }
    if (dirty) {
      entry.token=nonce()
      entry.until=now()+60000
    }
    return entries.get(entry.name)===entry ? entry.token : nonce()
  }
  return {
    version,
    invalidate(name){const entry=entries.get(name);if (entry) entry.dirty=true},
    close(){for(const item of entries.values()) remove(item)}
  }
}
