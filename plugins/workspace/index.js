import connection from './connection.js'
import { flags } from '../options.js'
import { h, R, setReact, style, button, icon, client, leaf, sourcePath, space } from './ui.js'
import { Reader, CodeTools, sourcePosition } from './reader.js'
import { GitView } from './git.js'
import { sessionFor, attachPanel, publishTabs } from './tabs.js'
import { Preferences } from './preferences.js'
import { takeColumn, registerPanel, deliverSearch } from './launcher.js'
import { Finder, rememberFile } from './search.js'
import { offsetOf } from './lines.js'

const roots = new WeakMap()
const editors = new Set()
let Boundary

function createBoundary() {
  return class Boundary extends R.Component {
    state={failed:false}
    static getDerivedStateFromError() { return {failed:true} }
    componentDidUpdate(prev,previous) {
      // One bad surface must not disable navigation for every later file in the thread.
      if (previous.failed && this.state.failed && prev.reveal!==this.props.reveal) this.setState({failed:false})
    }
    render() {
      if (!this.state.failed) return this.props.children
      return h(R.Fragment,null,h('div',{className:'mt-failure',role:'alert'},
        '增强面板不可用，已返回 T3 文件查看器。',button('重试工作区',()=>this.setState({failed:false}))),this.props.original)
    }
  }
}

export function render(react,props,Native,host) {
  setReact(react)
  const original=h(Native,props)
  if (!flags.workspace || !props.myGuard || props.attachment || props.dialog ||
      props.environmentId!==connection.environmentId || !props.threadRef) return original
  const root=props.cwd?.replace(/\/+$/,'')
  const entry=connection.workspaces.find(w=>w.root===root)
  if (!entry) return original
  let access
  try { access=props.myGuard(props) } catch { return original }
  if (!access.read) return original
  Boundary ||= createBoundary()
  const scope=JSON.stringify([props.environmentId,root,props.threadRef.threadId])
  const reveal=JSON.stringify([props.relativePath,props.revealRequestId])
  return h(Boundary,{key:scope,original,reveal},h(Workspace,{scope,Native,props,host,entry}))
}

// The host reapplies the blue row and gutter on each virtualized repaint.
// Once dismissed, suppress only this reveal until a new request is issued.
export function revealLine(element,line,attribute) {
  const node=element.closest('.mt-space')
  const c=node && roots.get(node)
  if (!c) return line
  c.revealAttribute=attribute
  return c.cleared===c.revealKey ? null : line
}

export function useSource(react,controller,file,text,canEdit,editor,content) {
  react.useLayoutEffect(()=>{
    if (!controller) return
    const c=controller
    const path=sourcePath(c.root,file)
    // The Files button opens the explorer before any source exists. Two
    // undefined paths alone cannot establish that there was a prior document.
    if (c.document && c.document.path===path && c.document.text!==text) c.hover.clear()
    c.document={path,text}
    c.source={file:path,text,canEdit,editor,content}
    c.notify()
    return ()=>{ c.source=null }
  },[controller,file,text,canEdit,editor,content])
}

export function editorQuote(container,editor,file,selection,contents) {
  const c=roots.get(container?.closest('.mt-space'))
  if (!c || !editor) return false
  const source=contents()
  const ranges=editor.getViewState()?.selections
  const excerpt = ranges?.length===1 ? selectedText(source,ranges[0]) : undefined
  return c.quote(file,{ ...selection,contents:source,myExcerpt:excerpt,editing:true })
}

export function selectedText(source,{start,end}) {
  const absolute = p=>offsetOf(source,p.line,p.character)
  const a=absolute(start), b=absolute(end)
  return a===b || a==null || b==null ? undefined : source.slice(Math.min(a,b),Math.max(a,b))
}

function currentFile(c) {
  const file=c.source
  if (!file?.file) return
  return {...file,text:file.editor?.current?.getText?.() ?? file.text}
}

function makeController(entry,session,notify) {
  const c={ root:entry.root, repos:entry.repos, session, notify, hover:new Map(), source:null }
  c.guard=()=>{
    const guard=c.props.myGuard(c.props)
    if (!guard.pending && [...editors].some(o=>o.root===c.root && (o.props.myPending?.size || o.props.selectedFilePending))) {
      return {...guard,pending:true}
    }
    return guard
  }
  c.current=()=>currentFile(c)
  c.getDirty=()=>[...editors].filter(other=>other.root===c.root && other !== c && other.props.selectedFilePending &&
    other.props.threadRef.threadId===c.props.threadRef.threadId)
    .map(currentFile).filter(file=>file?.file.endsWith('.lua') && typeof file.text==='string')
    .map(x=>({file:x.file,source:x.text}))
  c.request=client(c.root,connection.environmentId,c.guard)
  c.quote=(path,selection)=>{
    const file=sourcePath(c.root,path)
    if (!file || file.startsWith('/') || !c.props.composerDraftTarget || !c.guard().read) return false
    const repo=c.repos.find(r=>(c.root+'/'+file).startsWith(r+'/'))
    const origin=selection.editing && c.props.selectedFilePending ? '编辑缓冲，尚未保存' : '工作区源码'
    c.host.quote(c.props.composerDraftTarget,{filePath:file,...selection,excerpt:selection.myExcerpt,
      text:[origin,repo && ('仓库 '+leaf(repo)),'工作树 '+(repo || c.root)].filter(Boolean).join(' · ')})
    c.toast('引用已加入当前会话草稿')
    return true
  }
  c.remember=()=>{
    const mark=sourcePosition(c)
    if (mark) {
      session.nav.push(mark)
      if (session.nav.length>60) session.nav.shift()
    }
  }
  c.open=(target,remember=true)=>{
    if (remember && session.mode==='code') c.remember()
    // The host may create a new surface instead of updating this component.
    // Share the target (including its UTF-16 column) only within this thread.
    session.reveal={...target,until:performance.now()+6000}
    if (target.file===c.file) c.jump={...target}
    c.show('code')
    c.host.panels.getState().openFile(c.props.threadRef,target.file,(target.row || 0)+1,'kept')
    c.notify()
  }
  c.cancel=()=>c.query?.abort()
  return c
}

function Workspace({scope,props,Native,host,entry}) {
  const [,notify]=R.useReducer(n=>n+1,0)
  const [c]=R.useState(()=>makeController(entry,sessionFor(scope),notify))
  const {session}=c
  const [toast,say]=R.useState(null)
  const [prefs,setPrefs]=R.useState(false)
  const [search,setSearch]=R.useState(null)
  const [writing,setWriting]=R.useState(false)
  const [editFile,edit]=R.useState(null)
  const [revision,refresh]=R.useReducer(n=>n+1,0)
  const root=R.useRef(null)
  const marker=R.useRef(null)
  const file=sourcePath(entry.root,host.relative(props.relativePath,props.cwd))
  const viewKey=JSON.stringify([file,props.revealRequestId])
  const activeRepo=c.repos.find(p=>file && (c.root+'/'+file).startsWith(p+'/'))
  const allowGit=flags.history && c.repos.length>0
  if (!session.repo || !c.repos.includes(session.repo)) session.repo=activeRepo || c.repos[0]
  const isNew=marker.current !== viewKey
  const departing=isNew && marker.current!==null && !c.jump && c.mode==='code' ? sourcePosition(c) : null
  const mode=(!allowGit || isNew && file && !c.jump && session.last!==viewKey) ? 'code' : session.mode
  const editing=!!file && editFile===file
  const onScreen=props.openInShortcutEnabled!==false
  const show=mode=>{
    if (session.mode!==mode) {
      c.cancel()
      session.mode=mode
      notify()
    }
  }
  const startSearch=(kind,seed)=>{
    if (writing || prefs || root.current?.querySelector('[role="dialog"]:not(.mt-finder)')) return
    const doc=root.current.ownerDocument
    const selected=kind==='text' && root.current.contains(doc.activeElement) ? doc.getSelection()?.toString() : ''
    const initial=seed ?? (selected && selected.length<=240 && !/[\r\n]/.test(selected) ? selected : undefined)
    c.cancel()
    setSearch(prev=>({kind,initial,rev:(prev?.rev||0)+1}))
  }
  Object.assign(c,{host,props,revealKey:viewKey,onScreen,startSearch,blocked:!onScreen || !!prefs || !!search,mode,file,editing,edit,show,revision,refresh,prefs,writing,setWriting,setSearch,toast:text=>say({text})})
  R.useLayoutEffect(()=>{
    const node=root.current
    style(node.ownerDocument)
    roots.set(node,c)
    editors.add(c)
    const unregister=registerPanel(node,c)
    return ()=>{ unregister(); c.cancel(); roots.delete(node); editors.delete(c); c.hover.clear() }
  },[c])
  R.useLayoutEffect(()=>{
    if (!onScreen) {
      c.cancel()
      setSearch(null)
      return
    }
    if (isNew) {
      if (file) {
        const request=session.reveal
        if (request?.file===file && request.until>performance.now()) {
          c.jump=request
          session.reveal=null
        } else {
          if (departing) {
            session.nav.push(departing)
            if (session.nav.length>60) session.nav.shift()
          }
          c.jump=takeColumn(props.threadRef,c.root,file,props.revealLine) || null
        }
        if (!c.jump) c.caret=props.revealLine ? {file,row:props.revealLine-1,col:0} : null
        if (session.last!==viewKey || c.jump) {
          session.mode='code'
          if (activeRepo) session.repo=activeRepo
        }
      }
      c.cancel()
      if (!editing) edit(null)
      session.last=viewKey
      marker.current=viewKey
      notify()
    }
    deliverSearch(c)
    return attachPanel(c)
  },[viewKey,onScreen])
  R.useLayoutEffect(()=>{if (onScreen) publishTabs(c)})
  R.useEffect(()=>{
    if (onScreen && file && c.source?.file===file && typeof c.source.text==='string')
      rememberFile(c,file)
  },[file,onScreen,c.source?.file,c.source?.text!=null])
  R.useEffect(()=>{
    if (!toast) return
    const id=setTimeout(()=>say(null),3500)
    return ()=>clearTimeout(id)
  },[toast])
  R.useEffect(()=>{ c.hover.clear() },[props.workspaceMutationId,revision])
  const nav=(id,title,ico)=>button(title,()=>show(id),{icon:ico,css:'mt-tab','aria-pressed':mode===id,disabled:writing})
  const layered=mode!=='code'||c.blocked
  const active=!layered
  // Keep the editor mounted for cursor and undo state. Coalesce background
  // invalidations while covered by Git, unless edits may still be saving.
  const markerForSource=R.useRef(props.workspaceMutationId)
  const readSource=(mode==='code' && onScreen) || editing || props.selectedFilePending || isNew
  const sourceMutation=readSource ? props.workspaceMutationId : markerForSource.current
  R.useLayoutEffect(()=>{markerForSource.current=sourceMutation},[sourceMutation])
  const explorer=e=>e.target.matches?.('[role="searchbox"][data-workspace-focus-default]')
  const intercept=e=>{
    if (!active || !explorer(e) || (e.button!=null && e.button!==0)) return
    if (e.type==='input' && e.nativeEvent.isComposing) return
    e.preventDefault()
    e.stopPropagation()
    const value=e.type==='input' || e.type==='compositionend' ? e.target.value : ''
    if (value) e.target.value=''
    startSearch('file',value)
  }
  return h('section',{className:'mt-space',ref:root,'aria-label':'验收工作区','data-view':mode},
    h('nav',{className:'mt-bar mt-nav','aria-label':'工作区视图'},
      nav('code','代码','code'),allowGit && nav('local','本地变更','diff'),allowGit && nav('history','提交历史','history'),
      space(),
      icon('folder','快速打开文件 ⌘ P',()=>startSearch('file'),{disabled:writing}),
      icon('find','全局搜索 ⌘ ⇧ F',()=>startSearch('text'),{disabled:writing})),
    h('div',{className:'mt-body'},
      h('div',{className:'mt-source'+(mode==='code' ? '' : ' mt-conceal'),inert:layered},
        h(CodeTools,{c,active,openSettings:()=>setPrefs(true)}),
        h('div',{className:'mt-native',ref:node=>{ c.native=node },onPointerDownCapture:intercept,onInputCapture:intercept,onCompositionEndCapture:intercept},
          h(Native,{...props,workspaceMutationId:sourceMutation,myController:c,myReadOnly:!editing,openInShortcutEnabled:active})),
        h(Reader,{c,active,viewKey,editing})),
      onScreen && allowGit && mode!=='code' && h(GitView,{key:session.repo,c,mode,repo:session.repo,revision,mutation:props.workspaceMutationId})),
    toast && h('button',{type:'button',className:'mt-toast',role:'status',onClick:()=>say(null)},toast.text),
    prefs && h(Preferences,{c,onClose:()=>setPrefs(false)}),
    search && h(Finder,{c,key:search.kind,search,onClose:()=>setSearch(null)}))
}
