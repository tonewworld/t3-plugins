import { check, digest, nonce, oid, Notice } from './common.js'
import { planRewrite, applyRewrite } from './rewrite.js'
import { summary, commit, operation } from './history.js'

const intents = new Set(['fetch','pull','push','switch','create','cherry-pick','revert','drop','reset'])
const online = { remote: true, timeout: 90_000 }
const branch = name => 'refs/heads/' + name
const validName = name => typeof name === 'string' && name.length > 0 && name.length < 512 &&
  !/^[.-]|[\s\x00-\x1f\x7f]/u.test(name) && name !== 'HEAD' && !name.startsWith('refs/')

function canStart(input) {
  check(input.busy === false, '此工作树有正在执行的任务，结束后再操作')
  check(input.pending === false, '文件尚未保存，请先等待保存完成')
}
async function validateName(git, name) {
  check(validName(name), '分支名称无效')
  const valid = await git(['check-ref-format',branch(name)], { allow: [1,128] })
  check(valid.code === 0, '分支名称无效')
  return branch(name)
}
async function remoteIdentity(repo, remote) {
  const { git } = repo
  const urls = (await git(['remote','get-url','--all',remote])).text.trim().split('\n')
  const destinations = (await git(['remote','get-url','--push','--all',remote])).text.trim().split('\n')
  check(urls.length === 1 && destinations.length === 1 && urls[0] === destinations[0],
    '此远端有独立推送地址或多个目标，请使用外部 Git 工具')
  const mirror = await git(['config','--bool','--get','remote.' + remote + '.mirror'], { allow: [1] })
  check(mirror.text.trim() !== 'true', '此工作区不支持镜像远端')
  const tracking = (await git(['config','--get-all','remote.' + remote + '.fetch'], { allow: [1] })).text.trim().split('\n')
  check(tracking.every(x => !x || x.startsWith('^') || (x.split(':').length === 2 &&
    x.split(':')[1].startsWith('refs/remotes/' + remote + '/'))), '远端包含自定义的获取目标，请使用外部 Git 工具')
  return digest([urls, tracking])
}
async function remoteTip(repo, remote, ref) {
  const result = await repo.git(['ls-remote','--refs','--heads',remote,ref], online)
  const row = result.text.split('\n').find(line => line.split('\t')[1] === ref)
  if (!row) return ''
  const hash = row.split('\t')[0]
  check(oid(hash), '无法核对远端版本')
  return hash
}

async function fingerprint(repo) {
  const result = await repo.git(['status','--porcelain=v1','-z','--untracked-files=normal','--ignore-submodules=none'])
  const dirty = !!result.data.length
  check(!result.text.split('\0').some(row => /^(?:DD|AU|UD|UA|DU|AA|UU) /.test(row)), '存在冲突，请先在外部 Git 工具中处理')
  return { dirty, state: digest(result.text) }
}
async function prepare(repo, params, backupKey) {
  const { kind, remote, ref, name, hash, mainline } = params
  check(intents.has(kind), '不支持此操作')
  const [s, status] = await Promise.all([summary(repo), fingerprint(repo)])
  check(!s.ongoing, 'Git 操作尚未结束，请在外部处理后刷新')
  const refs = new Map(s.refs.map(r => [r.ref,r]))
  const find = id => {
    check(refs.has(id), '分支已变化，请重新选择')
    return refs.get(id)
  }
  const plan = {
    kind, path: repo.name, current: s.branch, head: s.head, dirty: status.dirty,
    from: '', sourceId: '', to: s.branch, targetId: s.head
  }
  const getClean = () => check(!status.dirty, '此操作要求工作区干净，请先处理本地变更')
  const needsBranch = () => check(s.branch && s.head, '请先切换到已有的本地分支')
  let identity = ''
  if (['fetch','push','pull'].includes(kind)) {
    check(s.remotes.includes(remote) && /^[\w.\-/]+$/u.test(remote) && !remote.startsWith('-'), '请选择有效远端')
    plan.remote = remote
    if (kind === 'pull') { getClean(); needsBranch(); check(ref === s.branch, 'Pull 目标必须为当前分支') }
    identity = await remoteIdentity(repo, remote)
    if (kind === 'fetch') {
      plan.from = remote
      plan.to = 'refs/remotes/' + remote + '/*'
      plan.targetId = ''
    } else {
      const local = find(ref)
      check(ref.startsWith('refs/heads/'), '请选择本地分支')
      const remoteRef = await validateName(repo.git, name)
      const tip = await remoteTip(repo, remote, remoteRef)
      plan.remoteRef = remoteRef
      plan.differentNames = remoteRef !== ref
      if (kind === 'pull') {
        check(tip, '此远端分支已不存在，请先获取分支')
        plan.from = remote + ' / ' + remoteRef
        plan.sourceId = tip
      } else {
        check(tip || params.publish === true, '远端没有此分支，请明确选择新建远端分支')
        check(!tip || !params.publish, '该远端分支已存在，请重新核对')
        plan.from = ref
        plan.sourceId = local.hash
        plan.to = remote + ' / ' + remoteRef
        plan.targetId = tip
        plan.publish = !tip
      }
    }
  } else if (kind === 'switch') {
    getClean()
    const target = find(ref)
    check(ref.startsWith('refs/heads/') && ref !== s.branch, '请选择其他本地分支')
    check(!target.occupied, '其他工作树正在使用此分支')
    plan.from = s.branch || 'HEAD'
    plan.sourceId = s.head
    plan.to = ref
    plan.targetId = target.hash
  } else if (kind === 'create') {
    plan.to = await validateName(repo.git, name)
    check(!refs.has(plan.to), '本地分支已存在')
    plan.targetId = ''
    plan.from = ref === 'HEAD' ? 'HEAD' : find(ref).ref
    plan.sourceId = ref === 'HEAD' ? s.head : find(ref).hash
    check(oid(plan.sourceId), '请选择有效的起始版本')
    if (params.track) {
      check(plan.from.startsWith('refs/remotes/'), '只能为远端分支设置跟踪')
      plan.track = true
    }
  } else if (kind==='drop' || kind==='reset') {
    getClean()
    needsBranch()
    await planRewrite(repo,params,plan,backupKey)
  } else {
    getClean()
    needsBranch()
    const info = await commit(repo, hash)
    plan.from = info.title
    plan.sourceId = info.hash
    plan.parents = info.parents
    if (info.parents.length > 1) {
      check(Number.isInteger(mainline) && mainline >= 1 && mainline <= info.parents.length, '请明确选择主线父提交')
      plan.mainline = mainline
    }
    const range = info.parents.length ? [info.parents[(plan.mainline || 1) - 1],hash] : [hash]
    plan.stat = (await repo.git(['diff-tree','--no-commit-id','--root','-r','--shortstat','--no-ext-diff','--no-textconv',...range,'--'])).text.trim()
  }
  return { plan, stamp: digest([plan, identity, status.state]) }
}

async function execute(repo, p) {
  const { git } = repo
  switch (p.kind) {
    case 'fetch':
      await git(['fetch','--no-tags','--no-recurse-submodules','--no-prune',p.remote], online)
      break
    case 'push':
      await git(['-c','push.followTags=false','push','--porcelain','--no-force','--recurse-submodules=no',
        p.remote, p.sourceId + ':' + p.remoteRef], online)
      break
    case 'pull': {
      await git(['fetch','--no-tags','--no-prune','--no-write-fetch-head','--no-recurse-submodules',p.remote,p.remoteRef], online)
      check(await remoteTip(repo,p.remote,p.remoteRef) === p.sourceId, '远端已变化，请重新核对', 'STALE')
      const [now, status, base] = await Promise.all([summary(repo), fingerprint(repo),
        git(['merge-base','--is-ancestor',p.head,p.sourceId],{allow:[1]})])
      check(!now.ongoing && !status.dirty && now.branch === p.current && now.head === p.head, '工作树已变化，请重新核对', 'STALE')
      check(base.code === 0, '无法快进，已停止。请在外部工具中处理分叉')
      await git(['merge','--no-autostash','--ff-only','--no-edit',p.sourceId])
      break
    }
    case 'switch':
      await git(['switch','--no-guess','--no-recurse-submodules','--',p.to.slice(11)])
      break
    case 'create':
      await git(['branch',p.track ? '--track' : '--no-track','--',p.to.slice(11),p.track ? p.from : p.sourceId])
      break
    case 'drop':
    case 'reset':
      return applyRewrite(repo,p,async()=>{
        const [state,status]=await Promise.all([summary(repo),fingerprint(repo)])
        check(!state.ongoing && !status.dirty && state.head===p.head && state.branch===p.current,
          '分支或工作区已变化，操作已停止','STALE')
      })
    case 'cherry-pick':
    case 'revert':
      await git([p.kind,'--no-edit',...(p.mainline ? ['-m',String(p.mainline)] : []),p.sourceId])
      break
    default: throw new Notice('操作无效')
  }
  return { done: p.kind }
}

// Plans are opaque, short-lived and bound to one repository, operation and UI instance.
export function operations({ now = () => Date.now(), changed = () => {} } = {}) {
  const tickets = new Map(), locks = new Set()
  return {
    async preview(repo, input) {
      canStart(input)
      check(!locks.has(repo.common), '此仓库正在执行写操作')
      const backupKey=nonce().slice(0,8)
      const { plan, stamp } = await prepare(repo, input, backupKey)
      for (const [key,value] of tickets) if (value.expires <= now()) tickets.delete(key)
      check(tickets.size < 100, '等待确认的请求过多，请稍后再试')
      const ticket = nonce(), expires = now() + 90_000
      tickets.set(ticket,{ name: repo.name, common: repo.common, view: input.view, input, stamp, expires, backupKey })
      return { ticket, expires, ...plan }
    },
    async confirm(repo, input) {
      const saved = tickets.get(input.ticket)
      tickets.delete(input.ticket)
      check(saved && saved.name === repo.name && saved.common === repo.common && saved.view === input.view &&
        saved.expires > now(), '确认已过期或工作树已变化，请重新核对', 'STALE')
      canStart(input)
      check(!locks.has(repo.common), '正在执行其他写操作，请刷新后重试')
      locks.add(repo.common)
      try {
        const next = await prepare(repo, saved.input, saved.backupKey)
        check(saved.stamp === next.stamp && saved.expires > now(), '来源、目标或工作树发生变化，请重新确认', 'STALE')
        try {
          return await execute(repo, next.plan)
        } catch (error) {
          if (await operation(repo)) throw new Notice('Git 操作暂停，已保留当前现场。请在外部处理冲突或完成操作，再刷新工作区', 'CONFLICT')
          throw error
        } finally { changed(repo.name) }
      } finally { locks.delete(repo.common) }
    },
    get busy() { return locks.size > 0 }
  }
}
