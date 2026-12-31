import http from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { workspace, repository, Notice, check, digest } from './common.js'
import { worktreeVersions } from './worktree.js'
import { filePair, changes, branchState, history } from './history.js'
import { operations } from './operations.js'
import { luaService } from './lua.js'
import { searchProject, invalidateSearch, snippet } from './search.js'
import { readJson } from './profiles.js'

export const ORIGIN = 't3code://app'
export const PROTOCOL = 1
const reads = new Map([['state',branchState],['history',history],['changes',changes],['file',filePair]])
const maxBody = 6_000_000

export function api(config) {
  const lua = luaService(config)
  const versions = worktreeVersions()
  const write = operations({ changed:repo=>{invalidateSearch(config);lua.invalidate(repo);versions.invalidate(repo)} })
  return {
    close(){invalidateSearch(config);lua.close();versions.close()},
    get busy() { return write.busy },
    async call(op, body, signal, progress) {
      const entry = await workspace(config,body)
      if (op === 'busy') return write.busy
      if (op === 'repos') return entry.repos.map(r=>r.path)
      if (op === 'search') return searchProject(config,entry,body,signal,progress)
      if (op === 'snippet') return snippet(entry,body)
      if (op.startsWith('lua/')) return lua.request(entry,op.slice(4),body,signal)
      check(reads.has(op) || op==='preview' || op==='confirm','此操作未注册')
      // A client going away during a confirmed operation cannot safely abort the Git command.
      const repo = await repository(entry,body.repo,op === 'confirm' ? undefined : signal)
      if (op === 'preview') return write.preview(repo,body)
      if (op === 'confirm') return write.confirm(repo,body)
      if (op==='state' && body.probe===true) {
        const [git,disk]=await Promise.all([branchState(repo),body.local ? versions.version(repo) : null])
        const stamp=digest(git)
        return {stamp,disk,git:body.known===stamp ? undefined : git}
      }
      const result=await reads.get(op)(repo,body)
      if (op==='changes' && body.hash===null) result.stamp=digest(result.files)
      if (result.stamp && result.stamp===body.known) return {unchanged:true}
      return result
    }
  }
}

function allowClient(req, token) {
  const auth = Buffer.from(req.headers.authorization || '')
  const expected = Buffer.from('Bearer '+token)
  return auth.length === expected.length && timingSafeEqual(auth,expected)
}

// T3 desktop's RemoteRequestHeaders policy removes its own Origin and Sec-Fetch-*
// on outgoing requests, including loopback. Never reflect arbitrary origins.
// The marker identifies this protocol, not a user. All data requests still
// require the per-install bearer token, exact host and registered environment.
function desktopRequest(req, origin) {
  const h = req.headers
  if (h.origin !== undefined) return h.origin === origin
  if (origin !== ORIGIN || Object.keys(h).some(key=>key.startsWith('sec-fetch-'))) return false
  if (req.method === 'POST') return h['x-my-t3-client'] === 'desktop-v1'
  if (req.method !== 'OPTIONS' || h['access-control-request-method'] !== 'POST') return false
  const names = new Set((h['access-control-request-headers'] || '').toLowerCase().split(',').map(s=>s.trim()))
  return ['authorization','content-type','x-my-t3-client'].every(key=>names.has(key))
}

async function json(req) {
  const chunks = []
  let total = 0
  for await (const data of req) {
    total += data.length
    check(total <= maxBody,'请求过大')
    chunks.push(data)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body && !Array.isArray(body) && typeof body === 'object') return body
  } catch {}
  throw new Notice('无效的工作区请求')
}

export function createServer(config,{ idleMs=0, origin=ORIGIN }={}) {
  check(/^[A-Za-z0-9_-]{40,100}$/.test(config.token),'请重新配置工作区本机授权')
  const service = api(config)
  let active = 0, idle
  function scheduleExit() {
    clearTimeout(idle)
    if (idleMs && !active && !service.busy) idle = setTimeout(()=>server.close(),idleMs)
  }
  const server = http.createServer({headersTimeout:9000,requestTimeout:15000,keepAliveTimeout:2500},async (req,res)=>{
    const { socket,headers } = req
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    if (socket.remoteAddress !== '127.0.0.1' || headers.host !== '127.0.0.1:'+socket.localPort ||
        !desktopRequest(req,origin) || !/^\/v1\/(?:lua\/)?[a-z]+$/.test(req.url)) {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Access-Control-Allow-Origin',origin)
    res.setHeader('Vary','Origin')
    if (req.method==='OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods','POST')
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, X-My-T3-Client')
      res.setHeader('Access-Control-Allow-Private-Network','true')
      res.setHeader('Access-Control-Max-Age','300')
      res.writeHead(204).end()
      return
    }
    if (req.method!=='POST' || !allowClient(req,config.token) || headers['content-type']!=='application/json') {
      res.writeHead(403).end()
      return
    }
    if (active >= 14 || Number(headers['content-length'])>maxBody) {
      res.writeHead(active >= 14 ? 429 : 413).end()
      return
    }
    active++
    clearTimeout(idle)
    const controller = new AbortController()
    res.once('close',()=>{ if (!res.writableFinished) controller.abort() })
    res.setHeader('Content-Type','application/json; charset=utf-8')
    try {
      const body = await json(req)
      let progress
      if (req.url==='/v1/search' && body.stream===true) {
        res.setHeader('Content-Type','application/x-ndjson; charset=utf-8')
        progress=matches=>{
          if (!res.destroyed) res.write(JSON.stringify({v:PROTOCOL,matches})+'\n')
        }
      }
      const data = await service.call(req.url.slice(4),body,controller.signal,progress)
      // Every text result has already gone out in an NDJSON batch. The last
      // record carries status only. File queries use a single normal response.
      if (progress && body.kind==='text') delete data.matches
      if (!res.destroyed) res.end(JSON.stringify({v:PROTOCOL,data}))
    } catch (error) {
      if (!res.destroyed) {
        const publicError = error instanceof Notice
        const message = publicError ? error.message : '无法读取当前工作区，请检查文件、仓库和本机服务'
        if (!res.headersSent) res.writeHead(publicError ? 400 : 500)
        res.end(JSON.stringify({v:PROTOCOL,error:message,code:publicError ? error.code : 'SERVICE'}))
      }
    } finally {
      active--
      scheduleExit()
    }
  })
  server.once('listening',scheduleExit)
  server.once('close',()=>{ clearTimeout(idle); service.close() })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  const config = await readJson(process.argv[2])
  const server = createServer(config,{idleMs:120_000})
  const fd = Number(process.argv[3])
  check(Number.isInteger(fd) && fd >= 3,'需要由本机按需服务启动')
  server.listen({fd})
  process.once('SIGTERM',()=>server.close())
}
