import {flags} from '../options.js'
import { scope } from './tabs.js'
import connection from './connection.js'

const enabled=(ref,cwd)=>flags.workspace && ref && typeof cwd==='string' &&
  ref.environmentId===connection.environmentId && connection.workspaces.some(w=>w.root===cwd.replace(/\/+$/,''))

// Native file tabs keep a line but not a column. Pass just one hint to the next
// matching reveal. Never use a Markdown target to choose or read a file here.
let pending
export function previewAt(ref,cwd,meta,path,directory,preview) {
  pending=undefined
  if (!directory && enabled(ref,cwd) && typeof path==='string' &&
      Number.isSafeInteger(meta.line) && meta.line>0 && Number.isSafeInteger(meta.column) && meta.column>0) {
    const root=cwd.replace(/\/+$/,'')
    const file=path.startsWith(root+'/') ? path.slice(root.length+1) : path.replace(/^\.\//,'')
    pending={ref,root,file,line:meta.line,col:meta.column-1,until:performance.now()+5000}
  }
  return preview(meta,path,directory)
}

export function takeColumn(ref,root,file,line) {
  const hint=pending
  if (!hint || hint.ref.environmentId!==ref.environmentId || hint.ref.threadId!==ref.threadId ||
      root!==hint.root || hint.file!==file || hint.line!==line || hint.until<performance.now()) return
  pending=undefined
  return {file,row:line-1,col:hint.col}
}

// Load before T3's shortcut handlers. A request may arrive while the active
// thread is still displaying its native diff or the panel is closed.
const headers=new Set()
const surfaces=new Set()
const visible=node=>node?.isConnected && node.getClientRects().length>0 &&
  !node.closest('[inert],[aria-hidden=true],[hidden]') && getComputedStyle(node).visibility!=='hidden'
let queued
export function registerPanel(node,c) {
  const entry={node,c,key:scope(c.props.threadRef,c.root)}
  surfaces.add(entry)
  return ()=>surfaces.delete(entry)
}
export function deliverSearch(c) {
  if (queued && queued.key===scope(c.props.threadRef,c.root) && c.props.openInShortcutEnabled!==false) {
    const {mode,until}=queued
    queued=null
    if (until>performance.now()) c.startSearch(mode)
  }
}
function command(e) {
  if (e.defaultPrevented || e.isComposing || e.keyCode===229 || !(e.metaKey || e.ctrlKey) || e.altKey) return
  const key=e.code || 'Key'+e.key?.toUpperCase()
  const mode=key==='KeyF' && e.shiftKey ? 'text' : key==='KeyP' && !e.shiftKey ? 'file' : null
  if (!mode || e.target?.closest?.('[role="dialog"]:not(.mt-finder),[aria-modal=true]:not(.mt-finder)')) return
  const head=[...headers].reverse().find(h=>visible(h.node))
  const candidates=[...surfaces].reverse().filter(s=>visible(s.node) && (!head || s.key===head.key))
  const active=candidates.find(s=>s.node.contains(e.target)) || candidates.find(s=>s.c.props.openInShortcutEnabled!==false)
  if (!head && !active) return
  e.preventDefault()
  e.stopImmediatePropagation()
  if(e.repeat) return
  if(active) {
    queued=null
    active.c.startSearch(mode)
  } else {
    queued={key:head.key,mode,until:performance.now()+4500}
    head.open()
  }
}
if (flags.workspace && globalThis.window) window.addEventListener('keydown',command,true)

function PanelButton({react:R,panels,thread,cwd}) {
  const ref=R.useRef(null)
  const key=scope(thread,cwd)
  const open=()=>panels.getState().open(thread,'files')
  R.useLayoutEffect(()=>{
    const head={key,open,node:ref.current}
    headers.add(head)
    return ()=>{headers.delete(head)}
  },[key,panels])
  const h=R.createElement
  return h('button',{ref,type:'button',title:'打开验收工作区','aria-label':'打开验收工作区',
    className:'pointer-events-auto inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
    style:{WebkitAppRegion:'no-drag',width:28,height:28,cursor:'pointer'},onClick:open},
    h('svg',{width:17,height:17,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.75,
      strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:'M7 7l-5 5 5 5m10-10 5 5-5 5M14 3l-4 18'})))
}

export function launcher(react,panels,thread,cwd) {
  return enabled(thread,cwd)?react.createElement(PanelButton,{react,panels,thread,cwd}):null
}
