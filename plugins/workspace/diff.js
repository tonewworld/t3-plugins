import {R,h,bar,space,icon,button,clip,short,leaf,note,address} from './ui.js'
import {useReviewRead} from './review-reads.js'
import {rowPoint} from './reader.js'
import {offsetOf} from './lines.js'

export const diffKey = x=>JSON.stringify([x.repo,x.hash,x.parent,x.before,x.after])
const sideOf=row=>row.closest('[data-deletions]') || row.dataset.lineType==='change-deletion' ? 'left':'right'

function endPoint(node,offset,root) {
  const element=node.nodeType===1 ? node : node.parentElement
  const row=element?.closest('[data-line]')
  if (!row || !root.contains(row)) return
  const at=rowPoint(row,node,offset)
  if (at) return {...at,side:sideOf(row)}
}

export function extract(root,selection,pair) {
  if (!selection || selection.isCollapsed || !root) return null
  const rng=selection.getComposedRanges?.({shadowRoots:[root]})?.[0] || root.getSelection?.()?.getRangeAt(0)
  if (!rng) return null
  const start=endPoint(rng.startContainer,rng.startOffset,root)
  const end=endPoint(rng.endContainer,rng.endOffset,root)
  if (!start || !end || start.side!==end.side || start.row>end.row) return null
  const {side}=start
  const text=pair[side]
  const a=offsetOf(text,start.row,start.col),b=offsetOf(text,end.row,end.col)
  if (a==null || b==null || a>=b) return null
  const stop=end.row>start.row && !end.col ? end.row-1 : end.row
  const excerpt=text.slice(a,b).replaceAll('\r\n','\n')
  if (!excerpt.trim()) return null
  return {side,startLine:start.row+1,endLine:stop+1,excerpt}
}

export function quotation(c,context,pair,range) {
  const {repo}=context
  const {hash,parent,before,after}=pair
  const left=range.side==='left'
  const pathname=left?before:after
  const id=left?parent:hash
  const info=[hash?'历史差异':'本地变更',left?'左侧':'右侧','仓库 '+leaf(repo),'工作树 '+repo,
    '版本 '+(id||'工作区'),'基准 '+(parent||'空树'),'比较 '+(hash||'工作区')]
  if (before && after && before!==after) info.push('重命名 '+before+' → '+after)
  return {filePath:address(c.root,repo,pathname),startLine:range.startLine,endLine:range.endLine,
    excerpt:range.excerpt,text:info.join(' · '),contents:pair[range.side],
    versioned:(hash ? '历史差异' : '本地变更')+' · '+(left?'左侧':'右侧')+' · '+(short(id)||'工作区')}
}

export function Diff({c,context,full=false,version,head}) {
  const {repo,hash,before,after}=context
  const key=diffKey(context)
  const local=hash===null
  const parent=local && full ? head : context.parent
  const result=useReviewRead(c,'file',{repo,hash,parent,before,after},local?version:c.revision)
  const pair=result.data
  const viewer=R.useRef(null)
  const [selection,set]=R.useState(null)
  const range=pair && selection?.pair===pair ? selection.value : null
  R.useEffect(()=>{set(null)},[pair])
  function quote() {
    if (!c.props.composerDraftTarget || !c.guard().read || !range) return
    c.host.quote(c.props.composerDraftTarget,quotation(c,context,pair,range))
    set(null)
    const lines=range.startLine===range.endLine?range.startLine:range.startLine+'–'+range.endLine
    c.toast('已将'+(range.side==='left'?'左':'右')+'侧 L'+lines+' 加入草稿')
  }
  const ready=pair && !pair.reason
  // A quiet background check must not remount Pierre, clear text selection
  // or reset expanded hunks, scroll position and the in-diff search.
  const comparison=R.useMemo(()=>ready && h(Comparison,{key:pair.parent+'/'+pair.stamp,c,context,viewer,pair,
    changed:value=>set(value ? {pair,value} : null)}),[pair,context])
  const actions=h(R.Fragment,null,
    range && button('引用到会话',quote,{css:'mt-primary',icon:'quote',title:'引用'+(range.side==='left'?'左':'右')+'实际选中文字',
      onMouseDown:e=>e.preventDefault(),disabled:!c.props.composerDraftTarget}),
    ready && icon('find','差异内查找 ⌘ F',()=>viewer.current?.openSearch({scope:'all'})),
    local && after && button('打开源码',()=>c.open({file:address(c.root,repo,after),row:range?.side==='right'?range.startLine-1:0,col:0},false),{icon:'open'}),
    full && local && icon('fetch','刷新工作区差异',c.refresh),
    !full && icon('pin','在新标签中打开差异',()=>c.pin(context)))
  return h('div',{className:'mt-diff','data-identity':key},
    !full && bar(clip(after || before,'mt-grow mt-codepath',
      [repo,before!==after && before,after || before].filter(Boolean).join('\n')),actions),
    h('div',{className:'mt-sides'},
      clip((short(pair?.parent || parent)||'空树')+'  '+(leaf(before)||'无文件'),'mt-old',before+' · '+(pair?.parent || parent || '空树')),
      h('div',{className:'mt-new'},clip((local?'工作区':short(hash))+'  '+(leaf(after)||'无文件'),'mt-grow',after+' · '+(hash||'工作区')),
        full && actions)),
    local && c.guard().pending && h('div',{className:'mt-info'},'有未保存的编辑，此处显示磁盘内容。保存后请刷新。'),
    ready && result.error && h('div',{className:'mt-issue'},'上次文件内容 · '+result.error,button('重试',c.refresh)),
    ready ? comparison :
      note(pair?.reason || result.error || '正在读取两侧文件…',result.error && button('刷新',c.refresh)))
}

function Comparison({c,context,viewer,pair,changed}) {
  const area=R.useRef(null)
  const {host}=c
  const colors=host.useColors()
  const items=R.useMemo(()=>{
    const {left,right,before,after}=pair
    const file=(name,contents)=>name ? {name,contents} : null
    const fileDiff=host.parse(file(before,left),file(after,right))
    return [{id:'comparison',type:'diff',fileDiff,version:1}]
  },[pair])
  const options=R.useMemo(()=>({...colors,disableFileHeader:true,diffStyle:'split',lineDiffType:'word-alt',
    overflow:'scroll',expandUnchanged:pair.left===pair.right,
    hunkSeparators:'line-info',searchOptions:{disableShortcuts:false}}),[colors.theme,colors.themeType,colors.preferredHighlighter,pair])
  const [alert,warn]=R.useState('')
  const last=R.useRef(changed)
  last.current=changed
  R.useEffect(()=>{
    const node=area.current
    const doc=node.ownerDocument
    const win=doc.defaultView
    const ctrl=new win.AbortController()
    let waiting=0,frame=0,count=0,scroller
    const restore=()=>{
      scroller=node.querySelector('.mt-diff-scroll')
      count++
      if ((!scroller?.querySelector('diffs-container') || count<3) && count<80) {frame=win.requestAnimationFrame(restore);return}
      if (scroller) {scroller.scrollTop=context.top||0; scroller.scrollLeft=context.left||0}
    }
    frame=win.requestAnimationFrame(restore)
    const remember=e=>{
      if (e.target.classList?.contains('mt-diff-scroll')) {
        context.top=e.target.scrollTop
        context.left=e.target.scrollLeft
      }
    }
    node.addEventListener('scroll',remember,{signal:ctrl.signal,capture:true})
    const refresh=()=>{
      win.clearTimeout(waiting)
      waiting=win.setTimeout(()=>{
        const root=node.querySelector('diffs-container')?.shadowRoot
        let selection
        try { selection=extract(root,doc.getSelection(),pair) } catch { selection=null }
        if (selection && selection.excerpt.length>32000) { warn('选中文字过长，请缩小到 32,000 字符内'); selection=null }
        else warn('')
        last.current(selection)
      },45)
    }
    doc.addEventListener('selectionchange',refresh,{signal:ctrl.signal})
    node.addEventListener('pointerup',refresh,{signal:ctrl.signal})
    return ()=>{
      ctrl.abort()
      win.clearTimeout(waiting);win.cancelAnimationFrame(frame)
    }
  },[pair,context])
  return h('div',{className:'mt-pierre',ref:area},
    alert && h('div',{className:'mt-info'},alert),
    h(host.Styled,{className:'mt-diff-scroll',items,options,viewerRef:viewer}))
}
