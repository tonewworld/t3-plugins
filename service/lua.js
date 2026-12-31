import path from 'node:path'
import { watch } from 'node:fs'
import { realpath } from 'node:fs/promises'
import search from './pinpoint/search.js'
import { JumpCache, localStore } from './pinpoint/cache.js'
import { documentation } from './pinpoint/documentation.js'
import navigation from './pinpoint/navigation.js'
import { compileRules } from './pinpoint/semantics.js'
import { listModels } from './pinpoint/http-model.js'
import { check, digest, Notice, isInside, safePath, fileText } from './common.js'
import { inspectBuffer } from './symbols.js'
import { readJson, saveJson, sanitize, storeDir, options } from './profiles.js'

const core = { ...navigation, documentation }
const available = new Set(['settings','save','clear','models','resolve','preview','excerpt'])
const allowedError = /^(?:模型|同名项|请将光标|光标位置|请从工作区|请先使用|相关候选|调用位置)/
function report(error, signal) {
  if (signal.aborted) throw signal.reason
  if (error instanceof Notice) throw error
  if (error.name === 'TimeoutError') throw new Notice('查询超时，可以检查模型服务或缩小搜索范围')
  if (allowedError.test(error.message)) throw new Notice(error.message)
  if (error.code === 'ENOENT') throw new Notice('本机程序或目标文件不存在，请刷新或检查安装')
  throw new Notice('Lua 查询未完成，请检查源码范围、服务连接与模型设置')
}

// Multiple views may ask the same question. Only abort the shared job after its last subscriber leaves.
function share(map, key, signal, work) {
  signal.throwIfAborted()
  let job = map.get(key)
  if (!job || job.controller.signal.aborted) {
    const controller = new AbortController()
    job = { controller, readers:0 }
    job.promise = Promise.resolve().then(()=>work(controller.signal)).finally(()=>{
      if (map.get(key) === job) map.delete(key)
    })
    map.set(key,job)
  }
  job.readers++
  return new Promise((resolve,reject)=>{
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort',abort,{once:true})
    job.promise.then(resolve,reject)
  }).finally(()=>{ if (!--job.readers) job.controller.abort() })
}

async function sourceFile(entry, file) {
  const full = path.join(entry.root, safePath(file))
  check(file.endsWith('.lua') && await realpath(full) === full, '请选择此项目内的 Lua 源码')
  return full
}

async function inputs(entry, request) {
  const { source, file, offset } = request
  check(typeof source === 'string' && source.length < 2_000_000 && !source.includes('\0'),'文件过大或不是文本')
  const full = await sourceFile(entry,file)
  const token = inspectBuffer(core,source,file,offset)
  check(token,'请将光标放在 Lua 标识符上')
  if (token.local) return token
  const roots = entry.luaRoots || [entry.root]
  check(search.inScope(full,roots,entry.exclude),'此文件不在已登记的 Lua 源码目录内')
  for (const dir of roots) check(isInside(entry.root,dir) && await realpath(dir) === dir,'Lua 源码目录已变化')
  const dirty = []
  check(Array.isArray(request.dirty ?? []) && (request.dirty?.length ?? 0) <= 32,'未保存的文件过多，请先保存部分文件')
  for (const item of (request.dirty ?? [])) {
    check(typeof item?.source === 'string' && item.source.length <= 2_000_000,'无效的编辑缓冲')
    if (item.file !== file) dirty.push([await sourceFile(entry,item.file),item.source])
  }
  const { mode, row, col, symbol, confirmed } = token
  return { mode, row, col, symbol, confirmed, file:full, source, roots, exclude:entry.exclude || [], dirty }
}

async function decorate(entry, input, result) {
  const open = new Map(input.dirty)
  open.set(input.file,input.source)
  const texts = new Map()
  const locations = []
  let doc, bytes = 0
  for (const hit of result.locations) {
    check(isInside(entry.root,hit.file) && search.inScope(hit.file,input.roots,input.exclude),'候选超出项目范围')
    const file = path.relative(entry.root,hit.file)
    if (!texts.has(file)) {
      const source = open.get(hit.file) ?? (await fileText(entry.root,file)).text
      check(typeof source === 'string','无法读取候选文件，请刷新')
      bytes += source.length
      check(bytes < 28_000_000, '候选文件过大，请缩小查询范围')
      texts.set(file,source.split(/\r?\n/))
    }
    const lines = texts.get(file), { row,col } = hit
    const text = lines[row]
    check(text?.slice(col,col+input.symbol.length) === input.symbol && digest(text) === hit.hash,
      '候选代码发生变化，请重新查询','STALE')
    if (input.mode==='definition' && result.decision !== 'confirm') doc = documentation(i=>lines[i],row,col,input.symbol)
    locations.push({ file, row, col, line:text.slice(0,1900), recommended:hit.recommended })
  }
  return { ...result, symbol:input.symbol, mode:input.mode, locations, doc }
}

export function luaService(config) {
  const stores = new Map(), tasks = new Map()
  function store(entry) {
    if (!stores.has(entry.root)) {
      const dir = storeDir(config,entry)
      const state = { dir, watchers:new Map(), version:0, failed:false }
      const problem = () => { state.failed = true }
      state.cache = new JumpCache(localStore(dir,problem),problem)
      state.path = path.join(dir,'settings.json')
      stores.set(entry.root,state)
    }
    return stores.get(entry.root)
  }
  function track(entry, state, roots) {
    // Only active queries need change observation. Watchers are discarded on idle shutdown.
    const dirs = [...roots,...entry.repos.map(r=>r.gitDir)]
    for (const dir of new Set(dirs)) {
      if (state.watchers.has(dir)) continue
      const isGit = entry.repos.some(r=>r.gitDir===dir)
      try {
        const watcher = watch(dir,{recursive:!isGit,persistent:false},(type,filename)=>{
          if (!filename || (isGit ? /^(HEAD|index|packed-refs|refs)/.test(filename) : /\.lua$/i.test(filename) || type==='rename')) state.cache.invalidate()
        })
        watcher.on('error',()=>{ watcher.close(); state.watchers.delete(dir); state.cache.invalidate() })
        state.watchers.set(dir,watcher)
      } catch { state.cache.invalidate() }
    }
  }
  const invalidate = name => {
    for (const [root,state] of stores) if (!name || isInside(root,name) || isInside(name,root)) {
      state.version++
      state.cache.invalidate()
    }
    for (const job of tasks.values()) job.controller.abort(new Notice('工作区已变化，请重试','STALE'))
  }
  async function route(entry, op, request, signal) {
    check(available.has(op),'未知 Lua 请求')
    const state = store(entry)
    const prefs = sanitize(await readJson(state.path,entry.initial || config.initial || {}))
    const info = async settings => {
      await state.cache.prune(settings.cacheDays)
      return { settings, cache:state.cache.info(), failed:state.failed,
        endpoints:{ magpie:config.magpieBaseUrl || 'http://127.0.0.1:3425/v1',
          compatible:config.externalBaseUrl || '', codex:!!config.codex },
        roots:(entry.luaRoots || [entry.root]).map(r=>path.relative(entry.root,r) || '.') }
    }
    if (op === 'settings') return info(prefs)
    if (op === 'clear') {
      invalidate(entry.root)
      await state.cache.clear()
      state.failed = false
      return info(prefs)
    }
    if (op === 'save') {
      const next = sanitize(request.settings)
      options(config,next)
      await saveJson(state.path,next)
      invalidate(entry.root)
      if (!next.cache) await state.cache.clear()
      return info(next)
    }
    if (op === 'models') {
      const service = options(config,sanitize(request.settings || prefs))
      check(service.provider!=='codex','请手动输入 Codex 模型 ID')
      return listModels(service,AbortSignal.any([signal,AbortSignal.timeout(8000)]))
    }
    if (op === 'excerpt') {
      const {file,row,col,symbol} = request
      const source=await sourceFile(entry,file)
      check(search.inScope(source,entry.luaRoots || [entry.root],entry.exclude),'此文件不在已登记的 Lua 源码目录内')
      const {text} = await fileText(entry.root,file)
      const lines = text?.split(/\r?\n/)
      check(Number.isInteger(row) && Number.isInteger(col) && symbol && lines?.[row]?.slice(col,col+symbol.length)===symbol,
        '目标已发生变化，请重新查询')
      return { first:Math.max(0,row-30), lines:lines.slice(Math.max(0,row-30),row+31).map(l=>l.slice(0,2000)) }
    }
    const input = await inputs(entry,request)
    if (input.local) return op==='preview' ? {direct:true,matches:[],total:input.local.total} : input.local
    const active = op === 'preview' && request.settings ? sanitize(request.settings) : prefs
    const { rules } = compileRules(active.projectSemanticsEnabled ? active.projectSemantics : [],input.mode)
    const key = digest([entry.root,state.version,op,active,input])
    return share(tasks,key,signal,async inner=>{
      const abort = AbortSignal.any([inner,AbortSignal.timeout(active.timeoutMs)])
      const base = { rules, rg:config.rg }
      if (op==='preview') {
        const plan = await search.planQuery(input,base,abort)
        return { mode:input.mode, direct:!!plan.direct, total:plan.total, matches:plan.semantics?.matches || [],
          skipped:plan.semantics?.skipped || 0, count:plan.candidates.length }
      }
      if (active.cache) track(entry,state,input.roots)
      let picker
      const settings = { ...base, ...options(config,active), cache:active.cache ? state.cache : undefined,
        pick:async(items,confidence,candidates)=>{
          picker = { decision:'confirm', confidence, total:candidates.length, retained:candidates.length,
            locations:items.map(item=>{
              const c = candidates[item.id-1]
              return { file:c.file, row:c.row, col:c.col, hash:digest(c.line), recommended:!!item.description }
            }) }
          return null
        } }
      const result = await search.resolve(input,settings,abort)
      abort.throwIfAborted()
      try { return await decorate(entry,input,picker || result) }
      catch (error) { state.cache.invalidate(); throw error }
    })
  }
  return {
    invalidate,
    close() {
      invalidate()
      for (const state of stores.values()) for (const watcher of state.watchers.values()) watcher.close()
      stores.clear()
    },
    async request(entry,op,request,signal) {
      try { return await route(entry,op,request,signal) }
      catch (error) { report(error,signal) }
    }
  }
}
