import path from 'node:path'
import { access } from 'node:fs/promises'
import { StringDecoder } from 'node:string_decoder'
import { check, digest, oid, asText, safePath, fileText, Notice } from './common.js'

const nul = text => text.length ? text.slice(0, -1).split('\0') : []
const pretty = ['refname','objectname','symref','upstream','upstream:remotename','upstream:remoteref','worktreepath',
  'push:remotename','push:remoteref']
const sentinels = ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer','BISECT_START','index.lock']
export async function operation(repo) {
  const flags = await Promise.all(sentinels.map(async key => {
    try { await access(path.join(repo.gitDir, key)); return key } catch { return '' }
  }))
  return flags.find(Boolean) || ''
}

export async function summary(repo) {
  const { git } = repo
  const [refs, symbolic, current, remotes, ongoing] = await Promise.all([
    git(['for-each-ref', '--format=' + pretty.map(n => '%(' + n + ')').join('%00'), 'refs/heads', 'refs/remotes']),
    git(['symbolic-ref','-q','HEAD'], { allow: [1] }),
    git(['rev-parse','--verify','-q','HEAD'], { allow: [1] }),
    git(['remote']), operation(repo)
  ])
  const list = []
  for (const row of refs.text.split('\n')) {
    if (!row) continue
    const [ref, hash, symref, upstream, remote, target, occupied, pushRemote, pushTarget] = row.split('\0')
    if (!oid(hash) || symref) continue
    list.push({ ref, hash, upstream, remote, target, occupied, pushRemote, pushTarget })
  }
  const branch = symbolic.text.trim(), head = current.text.trim()
  const upstream = list.find(x => x.ref === branch)?.upstream || ''
  return { path: repo.name, branch, head, refs: list, upstream, ongoing,
    remotes: remotes.text.trim().split('\n').filter(Boolean) }
}

// Only offer the combined history if the tracked tip adds commits.
// Equal tips and branches with no configured upstream cost no extra Git call.
export async function branchState(repo) {
  const state = await summary(repo)
  const tip = state.refs.find(r => r.ref === state.upstream)?.hash
  const extra = !!tip && !!state.head && tip !== state.head &&
    (await repo.git(['merge-base','--is-ancestor',tip,state.head], { allow: [1] })).code === 1
  return { ...state, upstreamAddsCommits:extra }
}

export async function commit(repo, id) {
  check(oid(id), '提交版本无效')
  const { text } = await repo.git(['show','-s','--no-patch','--format=%H%x00%P%x00%s', id, '--'])
  const [hash, parents, title] = text.trimEnd().split('\0')
  check(hash === id, '提交版本不可用')
  return { hash, parents: parents ? parents.split(' ') : [], title }
}

// Freeze a page to the exact tips of its selected branches, including divergent upstream history.
export async function history(repo, { ref = '@', query = '', cursor = null }) {
  check(typeof query === 'string' && query.length <= 200, '请输入较短的搜索词')
  const state = await summary(repo)
  const selected = state.refs.find(r => r.ref === ref)
  check(ref === '*' || ref === '@' || selected, '分支已变化，请刷新')
  const tips = [...new Set(ref === '*' ? [state.head, ...state.refs.map(r => r.hash)] :
    selected ? [selected.hash] : [state.head, state.refs.find(r => r.ref === state.upstream)?.hash])].filter(Boolean).sort()
  const scope = digest([repo.name, ref, tips, query])
  const skip = cursor?.skip ?? 0
  check(!cursor || (cursor.scope === scope && Number.isSafeInteger(skip) && skip >= 0 && skip < 100_000_000), '历史已更新，请刷新后继续', 'STALE')
  const rows = []
  if (!tips.length) return { rows, cursor: null }
  const search = query.trim().toLowerCase()
  const decoder = new StringDecoder()
  let pending = '', group = [], visited = 0, next = null
  // Read NUL fields rather than splitting arbitrary commit subjects on tabs, commas or lines.
  const fields = ['%H','%P','%an','%at','%s']
  if (search) fields.push('%b')
  await repo.git(['log', '--topo-order', '-z', '--format=' + fields.join('%x00'), '--skip=' + skip,
    ...(!search ? ['-n201'] : []), '--stdin', '--'], {
    input: tips.join('\n') + '\n', max: 600_000_000, timeout: 45_000,
    onChunk(chunk) {
      const parts = (pending + decoder.write(chunk)).split('\0')
      pending = parts.pop()
      check(pending.length < 4_000_000, '单条提交信息过长')
      for (const part of parts) {
        group.push(part)
        if (group.length < fields.length) continue
        const [hash, parents, author, at, title, body] = group
        group = []
        if (!search || [hash, author, title, body].some(x => x?.toLowerCase().includes(search))) {
          if (rows.length === 200) {
            next = { skip: skip + visited, scope }
            return false
          }
          rows.push({ hash, parents: parents ? parents.split(' ') : [], author, at: Number(at), title: title.slice(0, 600) })
        }
        visited++
      }
    }
  })
  return { rows, cursor: next }
}

async function comparison(repo, input) {
  const { hash, parent } = input
  if (hash === null) {
    const head = (await repo.git(['rev-parse','--verify','-q','HEAD'], { allow: [1] })).text.trim()
    check(parent === undefined || parent === head, '基准版本已变化，请刷新本地变更', 'STALE')
    return { hash: null, parent: head, parents: [] }
  }
  const info = await commit(repo, hash)
  const base = parent ?? info.parents[0] ?? ''
  check(info.parents.length ? info.parents.includes(base) : base === '', '请选择此提交的父提交')
  return { hash, parent: base, parents: info.parents }
}

// Git emits the raw records before the numstat records. A single pass avoids
// scanning a large working tree twice and keeps the two views consistent.
function parseChanges(raw) {
  const data = nul(raw), out = []
  let i = 0
  while (data[i]?.startsWith(':')) {
    const record = data[i++]
    const status = record[record.lastIndexOf(' ') + 1]
    const first = safePath(data[i++])
    const next = /[RC]/.test(status) ? safePath(data[i++]) : first
    out.push({ status, before: status === 'A' ? '' : first, after: status === 'D' ? '' : next })
  }
  const numbers = new Map()
  while (i < data.length) {
    const row = data[i++]
    const a = row.indexOf('\t'), b = row.indexOf('\t', a + 1)
    let key = row.slice(b + 1)
    if (!key) { i++; key = data[i++] }
    numbers.set(key, row.startsWith('-') ? { binary: true } :
      { added: Number(row.slice(0, a)), removed: Number(row.slice(a + 1, b)) })
  }
  return out.map(f => ({ ...f, ...numbers.get(f.after || f.before) }))
}

export async function changes(repo, input) {
  const context = await comparison(repo, input)
  const { hash, parent } = context
  const cmd = hash && !parent ? ['diff-tree', '--root', '-r', '--no-commit-id'] : ['diff']
  let base = parent
  if (!hash && !parent) {
    // Hashing the empty tree needs no write and works in SHA-256 repositories too.
    base = (await repo.git(['hash-object','-t','tree','--stdin'], { input: '' })).text.trim()
  }
  const [diff, others] = await Promise.all([
    repo.git([...cmd, '--no-ext-diff', '--no-textconv', '-M', '-z', '--raw', '--numstat',
      ...[base, hash].filter(Boolean), '--']),
    !hash && repo.git(['ls-files','-z','--others','--exclude-standard','--'])
  ])
  const files = parseChanges(diff.text)
  if (others) for (const after of nul(others.text)) files.push({ status: '?', before: '', after: safePath(after) })
  check(files.length <= 50000, '变更超过 5 万项，请先减少未跟踪文件')
  return { ...context, files }
}

const MAX_BYTES = 2_000_000
async function side(repo, hash, name) {
  if (!name) return { text: '' }
  safePath(name)
  if (hash === null) return fileText(repo.name, name, MAX_BYTES)
  check(oid(hash), '缺少文件版本')
  const info = (await repo.git(['ls-tree', '-z', '-l', hash, '--', name])).text
  const match = /^(\d+) blob ([a-f0-9]+) +(\d+)\t/.exec(info)
  if (!match || match[1] === '120000') return { reason: info ? '符号链接或子模块' : '文件不在此版本' }
  if (Number(match[3]) > MAX_BYTES) return { reason: '文件超过 2 MB' }
  const obj = await repo.git(['cat-file','blob', match[2]], { max: MAX_BYTES })
  return asText(obj.data)
}

// Check both limits without building an array of every line in a large blob.
function tooBig(text) {
  let start=0,count=1
  while (true) {
    const end=text.indexOf('\n',start)
    if (end<0) return text.length-start>20000
    if (end-start>20000 || ++count>30000) return true
    start=end+1
  }
}

export async function filePair(repo, input) {
  const ctx = await comparison(repo, input)
  const { before, after } = input
  check(typeof before === 'string' && typeof after === 'string' && (before || after), '请选择文件')
  const [left, right] = await Promise.all([side(repo, ctx.parent, before), side(repo, ctx.hash, after)])
    .catch(e => { if (e.code === 'ENOENT') throw new Notice('文件已移动或删除，请刷新'); throw e })
  const reason = left.reason || right.reason
  if (reason) return { reason }
  if (tooBig(left.text) || tooBig(right.text)) return { reason: '文件行数或行长超出预览上限' }
  return { ...ctx, before, after, left: left.text, right: right.text, stamp: digest([left.text, right.text]) }
}
