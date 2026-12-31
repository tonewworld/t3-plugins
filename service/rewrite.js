import path from 'node:path'
import { lstat } from 'node:fs/promises'
import { check, oid, safePath, Notice } from './common.js'
import { commit } from './history.js'

const abbrev=id=>id.slice(0,8)
const modes=new Set(['mixed','soft','keep'])

// Preview is read-only. The caller binds the selected revision, branch, mode,
// backup name and original tip to a single-use ticket and checks them again.
export async function planRewrite(repo,params,plan,backupKey) {
  const {kind,hash,mainline,mode,expectedHead,expectedBranch}=params
  const {git}=repo
  check(expectedHead===plan.head && expectedBranch===plan.current && plan.current.startsWith('refs/heads/'),
    '当前分支或提交已变化，请刷新后重新选择','STALE')
  const info=await commit(repo,hash)
  check((await git(['merge-base','--is-ancestor',hash,plan.head],{allow:[1]})).code===0,
    '该提交不在当前分支历史中，请核对分支')
  plan.from=info.title
  plan.sourceId=hash
  plan.backup='backup/t3-'+kind+'-'+abbrev(plan.head)+'-'+backupKey
  let stat
  if (kind==='reset') {
    check(modes.has(mode),'请选择 Reset 方式')
    check(hash!==plan.head,'当前分支已在此提交')
    plan.mode=mode
    stat=['diff',plan.head,hash]
  } else {
    check(hash!==plan.head || info.parents.length,'分支只有一个初始提交，无法移除')
    if (info.parents.length>1) {
      check(Number.isInteger(mainline) && mainline>0 && mainline<=info.parents.length,'请选择移除合并时保留的主线')
      plan.mainline=mainline
    }
    plan.parents=info.parents
    plan.base=info.parents[(plan.mainline || 1)-1] || ''
    stat=plan.base ? ['diff',plan.base,hash] : ['diff-tree','--no-commit-id','--root','-r',hash]
  }
  const range=hash+'..'+plan.head
  const [count,changes]=await Promise.all([
    git(['rev-list','--count',...(kind==='drop'?['--ancestry-path']:[]),range,'--']),
    git([...stat,'--shortstat','--no-ext-diff','--no-textconv','--'])
  ])
  plan.count=Number(count.text.trim())
  plan.stat=changes.text.trim()
}

// Rebuild only descendants of the dropped node. For each one, reapply its
// delta against the replacement parent in Git's object database. Unrelated
// parents keep their original hashes, including the other sides of merges.
// No checkout, index mutation, rebase state or ref update during this phase.
async function replay(repo,plan) {
  const {git}=repo
  if (!plan.count) return plan.base
  const range=plan.sourceId+'..'+plan.head
  const {text}=await git(['log','--no-show-signature','--no-decorate','--reverse','--topo-order',
    '--ancestry-path','--encoding=UTF-8','-z','--format=%H%x00%P%x00%an%x00%ae%x00%aI%x00%B',range,'--'])
  const fields=text.split('\0')
  check(fields.pop()==='' && fields.length===plan.count*6,'无法完整读取后续提交，已停止')
  const rewritten=new Map([[plan.sourceId,plan.base]])
  const empty=plan.base || (await git(['hash-object','-w','-t','tree','--stdin'],{input:''})).text.trim()
  for (let i=0;i<fields.length;i+=6) {
    const [hash,list,name,email,date,message]=fields.slice(i,i+6)
    const parents=list.split(' ')
    const base=parents.find(id=>rewritten.has(id))
    check(oid(hash) && parents.every(oid) && base,'提交父节点已变化，请刷新后再试')
    const replacement=rewritten.get(base) || empty
    const merge=await git(['merge-tree','--write-tree','--merge-base='+base,replacement,hash],{allow:[1]})
    check(!merge.code,'重放 '+abbrev(hash)+' 时发生冲突。已停止 Drop，当前分支和文件均未修改','CONFLICT')
    const tree=merge.text.trim()
    check(oid(tree),'无法核对重放后的文件树')
    const next=new Set(parents.map(parent=>rewritten.get(parent) ?? parent).filter(Boolean))
    const env={GIT_AUTHOR_NAME:name,GIT_AUTHOR_EMAIL:email,GIT_AUTHOR_DATE:date}
    const id=(await git(['commit-tree',tree,...[...next].flatMap(p=>['-p',p])],{env,input:message})).text.trim()
    check(oid(id),'无法核对重放后的提交')
    rewritten.set(hash,id)
  }
  const tip=rewritten.get(plan.head)
  check(oid(tip),'无法确定新分支位置，已停止')
  return tip
}

// A clean "git status" can still hide ignored files. Even --keep may replace
// them when the new tree introduces a tracked path at the same location.
async function protectNewFiles(repo,head,tip) {
  const {text}=await repo.git(['diff','--name-only','--no-renames','--no-ext-diff','--no-textconv',
    '--diff-filter=A','-z',head,tip,'--'])
  const files=text.split('\0').filter(Boolean)
  for (let i=0;i<files.length;i+=32) {
    await Promise.all(files.slice(i,i+32).map(async file=>{
      check(!file.includes('\ufffd'),'文件名编码无法核对，已停止')
      try { await lstat(path.join(repo.name,safePath(file))) }
      catch (error) { if (error.code==='ENOENT') return }
      throw new Notice('目标路径已有本地文件或目录，请先检查 '+file)
    }))
  }
}

export async function applyRewrite(repo,plan,verify) {
  const {git}=repo
  const drop=plan.kind==='drop'
  const tip=drop ? await replay(repo,plan) : plan.sourceId
  const mode=drop ? 'keep' : plan.mode
  if (mode==='keep') await protectNewFiles(repo,plan.head,tip)
  await verify()
  // Atomic comparison of the original branch and creation of a fresh local
  // recovery branch. Never repoint an existing backup or a remote branch.
  await git(['update-ref','--stdin'],{input:
    'verify HEAD '+plan.head+'\ncreate refs/heads/'+plan.backup+' '+plan.head+'\n'})
  try {
    const ref=(await git(['symbolic-ref','-q','HEAD'])).text.trim()
    check(ref===plan.current,'分支已切换，操作停止')
    await git(['reset','--'+mode,'--no-recurse-submodules',tip,'--'],{timeout:120_000})
  } catch (error) {
    throw new Notice(error.message+'。原提交保存在本地分支 '+plan.backup,'GIT')
  }
  const message=(drop?'Drop':'Reset')+' 完成 · '+abbrev(plan.head)+' → '+abbrev(tip)+' · 本地备份 '+plan.backup
  return {done:plan.kind,current:plan.current,head:tip,backup:plan.backup,message}
}
