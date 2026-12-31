import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { realpath, open, lstat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { spawn } from 'node:child_process'

export class Notice extends Error {
  constructor(message, code = 'INVALID') { super(message); this.code = code }
}
export function check(ok, message, code) { if (!ok) throw new Notice(message, code) }
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const nonce = () => randomBytes(24).toString('base64url')
export const isInside = (root, p) => p === root || p.startsWith(root + path.sep)
export const oid = text => typeof text === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(text)
export function safePath(p) {
  check(typeof p === 'string' && p && !p.includes('\0') && !p.split('/').some(n => !n || n === '.' || n === '..' || n.toLowerCase() === '.git'), '路径不属于当前项目')
  return p
}

export async function fileText(root, name, limit = 2_000_000) {
  const full = path.join(root, safePath(name))
  const info = await lstat(full)
  if (!info.isFile()) return { reason: '符号链接或子模块' }
  check(await realpath(full) === full, '路径包含符号链接')
  if (info.size > limit) return { reason: '文件过大' }
  const fd = await open(full, constants.O_NOFOLLOW | constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = await fd.stat()
    check(stat.ino === info.ino && stat.dev === info.dev && stat.isFile(), '文件已变化，请刷新')
    const bytes = Buffer.alloc(info.size + 1)
    const read = await fd.read(bytes, 0, bytes.length, 0)
    check(read.bytesRead === info.size, '文件已变化，请刷新')
    return asText(bytes.subarray(0, read.bytesRead))
  } finally { await fd.close() }
}

export function asText(bytes) {
  if (bytes.includes(0)) return { reason: '二进制文件' }
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) } }
  catch { return { reason: '非 UTF-8 文件' } }
}

function cleanError(text) {
  return text.replace(/\b(?:https?|ssh):\/\/\S+/gi, '‹远端›')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(-650)
}

export function run(program, args, { cwd, signal, timeout = 25_000, max = 24_000_000,
  allow = [], input, env = {}, onChunk, remote = false } = {}) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const proc = spawn(program, args, { cwd, shell: false, stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32', env: { ...process.env, ...env } })
    const chunks = []
    let length = 0, stderr = '', failure, stopped = false, force
    const stop = error => {
      if (stopped) return
      stopped = true
      failure = error
      function terminate(sig) {
        if (proc.pid) try { process.kill(process.platform === 'win32' ? proc.pid : -proc.pid, sig) } catch {}
      }
      terminate('SIGTERM')
      force = setTimeout(() => terminate('SIGKILL'), 1600)
      force.unref()
    }
    const abort = () => stop(signal.reason)
    const timer = setTimeout(() => stop(new Notice('操作超时，请刷新确认当前状态', 'TIMEOUT')), timeout)
    signal?.addEventListener('abort', abort, { once: true })
    proc.once('error', () => stop(new Notice('无法启动本机命令，请检查安装与文件权限')))
    proc.stdin.on('error', () => {})
    proc.stdin.end(input)
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', s => { stderr = (stderr + s).slice(-4096) })
    proc.stdout.on('data', chunk => {
      if (stopped) return
      if ((length += chunk.length) > max) return stop(new Notice('结果过大，请缩小范围后再试', 'LIMIT'))
      if (!onChunk) return chunks.push(chunk)
      try { if (onChunk(chunk) === false) stop() } catch (e) { stop(e) }
    })
    proc.once('close', code => {
      clearTimeout(timer)
      clearTimeout(force)
      signal?.removeEventListener('abort', abort)
      if (failure) return reject(failure)
      if (!stopped && code !== 0 && !allow.includes(code)) {
        const msg = remote ? '远端操作未完成。请检查认证、网络、分支权限或是否需要先同步，再刷新确认结果' : cleanError(stderr)
        return reject(new Notice(msg || 'Git 操作未完成，请检查当前状态', 'GIT'))
      }
      const data = Buffer.concat(chunks)
      resolve({ code, data, text: data.toString('utf8') })
    })
  })
}

// Only registered working directories are accepted. Never infer a parent checkout from a subfolder.
export async function workspace(config, input) {
  const entry = config.workspaces.find(w => w.root === input.root)
  check(entry && input.environmentId === config.environmentId, '此本机工作区没有登记', 'SCOPE')
  check(await realpath(entry.root) === entry.root, '工作区位置已改变，请重新登记')
  return entry
}

export async function repository(entry, name, signal) {
  const registered = entry.repos.find(r => r.path === name)
  check(registered && isInside(entry.root, name) && await realpath(name) === name, '未登记此工作树', 'SCOPE')
  const git = (args, options = {}) => run('/usr/bin/git', [
    '--no-pager', '--literal-pathspecs', '-c', 'color.ui=false', '-c', 'core.fsmonitor=false',
    '-c', 'log.showSignature=false', ...args
  ], { cwd: name, signal, ...options, env: { ...options.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1',
    GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: '/usr/bin/true', GIT_MERGE_AUTOEDIT: 'no',
    GIT_SSH_COMMAND: '/usr/bin/ssh -o BatchMode=yes', LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1' } })
  const info = await git(['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir'])
  const [top, gitDir, common] = info.text.split('\n')
  check(top === name && gitDir === registered.gitDir && common === registered.common,
    '仓库或工作树位置已改变，请重新登记', 'SCOPE')
  check(await realpath(common) === common && await realpath(gitDir) === gitDir, '工作树目录已改变')
  return { name, git, gitDir, common, root: entry.root }
}
