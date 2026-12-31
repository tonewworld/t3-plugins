import { R,h,Modal,bar,icon,button,space,clip,label,short,badge,field,select,note } from './ui.js'
import {VirtualRows} from './lists.js'

const resetChoices=[
  ['mixed','Mixed · 保留改动，放回工作区'],
  ['soft','Soft · 保留改动，放回暂存区'],
  ['keep','Keep · 已跟踪文件随分支回到此版本']
]
const titles={drop:'Drop · 移除此提交',reset:'Reset · 回到此提交',fetch:'Fetch · 获取远端更新',pull:'Pull · 快进当前分支',push:'Push · 推送到远端',
  create:'新建本地分支',switch:'切换工作树分支','cherry-pick':'Cherry-pick · 应用提交',revert:'Revert · 生成撤销提交'}
const hints={drop:'只改当前本地分支。后续提交会重新生成，原签名无法保留。遇到冲突时停止，不切换分支。',
  reset:'仅移动当前本地分支。远端保持不变，已推送的提交可能会在下次 Pull 时重新出现。',
  fetch:'只获取指定远端，不切换工作树。',pull:'只允许快进当前分支。其他目标需要先切换。',push:'使用明确的目标，不强推，不修改跟踪关系。',
  create:'新建完成后保留当前分支。',switch:'切换前需要保存文件并保持工作区干净。',
  'cherry-pick':'在当前分支生成新提交。有冲突时保留现场，请在外部 Git 工具处理。',
  revert:'在当前分支创建反向提交。有冲突时保留现场，请在外部 Git 工具处理。'}
const localRows=git=>git.refs.filter(r=>r.ref.startsWith('refs/heads/'))
const remoteRows=(git,remote)=>git.refs.filter(r=>r.ref.startsWith('refs/remotes/'+remote+'/'))
const kindOf=r=>r?.ref?.startsWith('refs/remotes/')?'remote':'local'
const remoteName=(git,r)=>git.remotes.filter(v=>r?.ref.startsWith('refs/remotes/'+v+'/')).sort((a,b)=>b.length-a.length)[0]
const shortRemote=(ref,remote)=>ref.slice(('refs/remotes/'+remote+'/').length)
const input=(title,value,onChange,placeholder='')=>h('input',{value,placeholder,'aria-label':title,className:'mt-field-input',autoComplete:'off',
  spellCheck:false,onChange:e=>onChange(e.target.value)})

export function BranchPicker({c,git,mem,invoke,browse,onClose}) {
  const [kind,set]=R.useState(mem.ref.startsWith('refs/remotes/')?'remote':'local')
  const [filter,search]=R.useState('')
  const [active,pick]=R.useState(mem.ref==='@' ? git.branch : mem.ref)
  const tracked=git.upstream.startsWith('refs/remotes/')?'远端':'跟踪分支'
  const [memory]=R.useState({})
  const rows=R.useMemo(()=>git.refs.filter(r=>kindOf(r)===kind && label(r.ref).toLowerCase().includes(filter.toLowerCase())),[kind,filter,git])
  const target=rows.find(r=>r.ref===active)
  const disabled=!!git.ongoing || !c.guard().write
  const listButton=(id,title)=>button(title,()=>{memory.scroll=0;set(id)},{'aria-pressed':kind===id})
  const learn=ref=>{pick(ref)}
  return h(Modal,{title:'浏览分支',onClose,focus:'input'},
    h('div',{className:'mt-form'},
      clip(git.path,'mt-dim'),
      git.upstreamAddsCommits && bar(button('当前分支和'+tracked+'更新',()=>browse('@'),
        {'aria-pressed':mem.ref==='@',title:'同时浏览当前分支和 '+label(git.upstream)+' 的提交'}),
        clip(label(git.upstream),'mt-dim mt-grow')),
      bar(button('全部分支',()=>browse('*'),{'aria-pressed':mem.ref==='*'}),listButton('local','本地'),listButton('remote','远程'),input('查找分支',filter,v=>{memory.scroll=0;search(v)},'查找分支')),
      h('div',{className:'mt-branches'},rows.length ?
        h(VirtualRows,{name:'分支',key:kind+filter,memory,count:rows.length,selected:rows.indexOf(target),
          choose:i=>learn(rows[i].ref),confirm:i=>browse(rows[i].ref),render:i=>{
            const row=rows[i]
            return h(R.Fragment,null,row.ref===git.branch && badge('当前','mt-active'),mem.ref===row.ref && row.ref!==git.branch && badge('浏览'),
              clip(label(row.ref),'mt-grow',row.ref),row.occupied && row.ref!==git.branch && badge('其他工作树'),
              clip(short(row.hash),'mt-mono mt-dim',row.hash))
          }}) : note('没有匹配的分支')),
      target && h('div',{className:'mt-wrap mt-mono'},target.ref),
      h('small',null,'浏览只改变提交列表。切换分支和创建分支需要单独确认。')),
    bar(button('新建分支',()=>invoke('create',{start:target?.ref || 'HEAD'}),{icon:'plus',disabled}),space(),
      kind==='local' && button('切换到此分支',()=>invoke('switch',{ref:active}),{disabled:disabled || !target || !!target.occupied || active===git.branch}),
      kind==='remote' && button('建立本地跟踪',()=>invoke('create',{start:target?.ref,track:true}),{disabled:disabled || !target}),
      button('浏览提交',()=>browse(active),{disabled:!target,css:'mt-primary'})))
}

export function tracking(git,ref,push=false) {
  const row=git.refs.find(r=>r.ref===ref)
  const remote=push && row?.pushRemote ? row.pushRemote : row?.remote
  const target=push && row?.pushTarget ? row.pushTarget : remote===row?.remote ? row?.target : ''
  const known=git.remotes.includes(remote)
  return {ref,remote:known?remote:git.remotes[0]||'',name:known && target?.startsWith('refs/heads/')?target.slice(11):'',publish:false}
}
function init(git,kind,params) {
  if (kind==='switch') return {ref:params.ref}
  if (kind==='create') {
    const remote=remoteName(git,{ref:params.start})
    return {ref:params.start,name:params.track && remote?shortRemote(params.start,remote):'',track:!!params.track}
  }
  if (kind==='drop' || kind==='reset') return {hash:params.commit.hash,mainline:0,mode:'mixed',
    expectedHead:git.head,expectedBranch:git.branch}
  if (kind==='cherry-pick' || kind==='revert') return {hash:params.commit.hash,mainline:0}
  return tracking(git,git.branch,kind==='push')
}
const option=r=>[r.ref,label(r.ref)+'  ·  '+short(r.hash)]

function SyncFields({kind,git,value,update}) {
  const {ref,remote,name,publish}=value
  const push=kind==='push'
  const options=remoteRows(git,remote).map(r=>[shortRemote(r.ref,remote),shortRemote(r.ref,remote)+'  ·  '+short(r.hash)])
  if (name && !options.some(x=>x[0]===name) && !publish) options.unshift([name,name+' · 跟踪分支'])
  const destination=field('远端',select(remote,git.remotes.map(r=>[r,r]),v=>update({remote:v,name:'',publish:false}),'远端'))
  if (kind==='fetch') return destination
  const local=field(push?'来源 · 本地分支':'目标 · 当前分支',
    select(ref,[['','请选择本地分支'],...localRows(git).map(option)],v=>update(tracking(git,v,push)),'本地分支',{disabled:!push}))
  const remoteBranch=field(push?'目标 · 远端分支':'来源 · 远端分支',publish ?
    input('新远端分支',name,v=>update({name:v}),'输入完整的分支名称') :
    select(name,[['','请选择远端分支'],...options],v=>update({name:v}),'远端分支'))
  return h(R.Fragment,null,destination,push && local,remoteBranch,
    push && h('label',{className:'mt-check'},h('input',{type:'checkbox',checked:publish,
      onChange:e=>update({publish:e.target.checked,name:''})}),'新建远端分支'),
    !push && local)
}

function GitFields({kind,git,params,value,update}) {
  if (kind==='switch') return field('切换到',select(value.ref,localRows(git).filter(r=>!r.occupied).map(option),ref=>update({ref}),'切换到'))
  if (kind==='create') return h(R.Fragment,null,
    field('本地分支名',input('本地分支名',value.name,name=>update({name}),'例如 feature/fix-label')),
    field('起始版本',select(value.ref,[['HEAD','当前 HEAD · '+short(git.head)],...git.refs.map(option)],ref=>update({ref,track:false}),'起始版本')),
    value.ref.startsWith('refs/remotes/') && h('label',{className:'mt-check'},h('input',{
      type:'checkbox',checked:value.track,onChange:e=>update({track:e.target.checked})}),'跟踪此远端分支'))
  if (params.commit) return h(R.Fragment,null,
    h('p',{className:'mt-wrap'},params.commit.title),h('code',{className:'mt-wrap'},params.commit.hash),
    kind==='reset' ? field('如何处理后续改动',select(value.mode,resetChoices,mode=>update({mode}),'Reset 方式')) :
    params.commit.parents.length>1 && field(kind==='drop'?'保留的主线父提交':'主线父提交',select(String(value.mainline),[['0','请选择主线，不能沿用浏览基准'],
      ...params.commit.parents.map((id,i)=>[String(i+1),'父 '+(i+1)+' · '+id])],v=>update({mainline:Number(v)}),'主线父提交')))
  return h(SyncFields,{kind,git,value,update})
}

function Verified({plan}) {
  const item=(title,ref,id)=>h('div',{className:'mt-confirm-side'},h('small',null,title),
    h('strong',{className:'mt-wrap'},ref||'分离的 HEAD'),id && h('code',{className:'mt-wrap'},id))
  if (plan.backup) {
    const drop=plan.kind==='drop'
    return h(R.Fragment,null,
      item('当前分支',label(plan.current),plan.head),
      item(drop?'移除此提交':'回到此提交',plan.from,plan.sourceId),
      drop && plan.mainline && item('保留主线 · 另一侧合入的改动将一并移除','父提交 '+plan.mainline,plan.base),
      h('strong',null,drop ? (plan.count?'后续 '+plan.count+' 条提交会重放，提交 ID 将变化。':'移除分支顶端的提交。') :
        '分支回退 '+plan.count+' 条提交 · '+resetChoices.find(([mode])=>mode===plan.mode)[1]),
      plan.stat && h('p',null,plan.stat),
      item('执行前创建本地备份分支',plan.backup))
  }
  return h(R.Fragment,null,
    plan.differentNames && h('div',{className:'mt-issue'},'本地和远端分支名称不同，请核对方向。'),
    item('来源',plan.from,plan.sourceId),h('div',{className:'mt-arrow'},'↓'),
    item(plan.publish?'目标 · 新建远端分支':'目标',plan.to,plan.targetId),
    plan.mainline && item('主线父提交 '+plan.mainline,plan.parents[plan.mainline-1]),
    plan.stat && h('p',null,plan.stat),plan.dirty && h('p',{className:'mt-info'},'工作区有未提交修改，此操作不包含这些改动。'))
}

export function Operation({c,kind,params,git,onClose}) {
  const [value,change]=R.useState(()=>init(git,kind,params))
  const [plan,set]=R.useState(null)
  const [busy,pending]=R.useState('')
  const [error,warn]=R.useState('')
  const job=R.useRef(null)
  R.useEffect(()=>()=>{ if (!job.current?.writing) job.current?.abort() },[])
  const update=next=>{change(v=>({...v,...next}));warn('');set(null)}
  const valid=params.commit ? (kind==='reset' || params.commit.parents.length<2 || value.mainline>0) :
    kind==='fetch'?value.remote:kind==='switch'?value.ref:value.ref && value.name.trim()
  async function run(){
    if (job.current || !valid) return
    const ctrl=new AbortController()
    job.current=ctrl
    ctrl.writing=!!plan
    pending(plan?'执行中…':'核对中…')
    warn('')
    try {
      if (!plan) {
        const preview=await c.request('preview',{repo:git.path,kind,...value},ctrl.signal)
        if (!ctrl.signal.aborted) set(preview)
      } else {
        c.setWriting(true)
        const result=await c.request('confirm',{repo:git.path,ticket:plan.ticket})
        onClose(result)
      }
    } catch (error) {
      if (ctrl.signal.aborted) return
      if (plan) onClose({message:error.message})
      else warn(error.message)
    } finally {
      c.setWriting(false)
      pending('')
      job.current=null
    }
  }
  return h(Modal,{title:titles[kind],locked:!!plan && !!busy,onClose:()=>onClose()},
    h('fieldset',{className:'mt-form',disabled:!!busy},
      h('div',{className:'mt-wrap'},'工作树 '+git.path),h('small',{className:'mt-wrap'},'当前 '+(plan ? plan.current || plan.head : git.branch || git.head || '无提交')),
      plan ? h(Verified,{plan}) : h(GitFields,{kind,git,params,value,update}),
      h('div',{className:'mt-info'},hints[kind]),
      error && h('div',{className:'mt-issue',role:'alert'},error)),
    bar(button('取消',()=>onClose(),{disabled:!!plan && !!busy}),space(),
      plan && button('重新选择',()=>set(null),{disabled:!!busy}),
      button(busy || (plan?(plan.backup?'确认 '+(kind==='drop'?'Drop':'Reset'):'确认执行'):'核对来源与目标'),run,
        {disabled:!!busy || !valid,css:plan?.backup?'mt-danger':'mt-primary'})))
}

const commitActions=[
  ['cherry-pick','Cherry-pick','应用此提交','pick'],
  ['revert','Revert','创建撤销提交','undo'],
  ['drop','Drop','移除此提交','drop'],
  ['reset','Reset','回到此提交','history']
]

export function CommitMenu({commit,x,y,git,disabled,dismiss,invoke}) {
  const ref=R.useRef(null)
  R.useLayoutEffect(()=>{
    const node=ref.current,box=node.offsetParent.getBoundingClientRect()
    node.style.left=Math.max(4,Math.min(box.width-node.offsetWidth-5,x-box.left))+'px'
    node.style.top=Math.max(4,Math.min(box.height-node.offsetHeight-5,y-box.top))+'px'
    const doc=node.ownerDocument
    const ctrl=new doc.defaultView.AbortController()
    const outside=e=>{if(!node.contains(e.target)) dismiss()}
    for (const name of ['pointerdown','focusin','wheel']) doc.addEventListener(name,outside,{capture:true,signal:ctrl.signal})
    const current=doc.activeElement
    ;(node.querySelector('button:enabled') || node).focus({preventScroll:true})
    return ()=>{
      ctrl.abort()
      if (node.contains(doc.activeElement) && current?.isConnected) current.focus({preventScroll:true})
    }
  },[x,y,commit])
  const keys=e=>{
    if (e.key==='Escape') dismiss()
    else if (e.key==='ArrowUp' || e.key==='ArrowDown') {
      const items=[...ref.current.querySelectorAll('button:enabled')]
      const next=(items.indexOf(e.target)+(e.key==='ArrowUp'?-1:1)+items.length)%items.length
      items[next]?.focus()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  return h('div',{role:'menu','aria-label':'提交操作',className:'mt-commit-menu',ref,tabIndex:-1,
    onKeyDown:keys,onContextMenu:e=>e.preventDefault()},
    h('div',{className:'mt-commit-title'},h('code',null,short(commit.hash)),clip(commit.title,'mt-grow')),
    commitActions.map(([kind,name,label,icon])=>button(h(R.Fragment,null,h('span',null,name),space(),h('small',null,label)),
      ()=>{dismiss();invoke(kind,{commit})},{icon,key:kind,role:'menuitem','aria-label':name,
        disabled:disabled || !git.branch || (kind==='reset' && commit.hash===git.head)})))
}
