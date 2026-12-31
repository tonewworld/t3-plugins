// Review tabs live in the native scroll strip. A historical blob never gets
// registered as a filesystem path, a save target or a right-panel attachment.
const sessions=new Map()
const subscribers=new Set()
let revision=0
const subscribe=fn=>{subscribers.add(fn);return ()=>subscribers.delete(fn)}
const snapshot=()=>revision
function changed(){
  revision++
  for (const fn of subscribers) fn()
}
export const scope=(ref,root)=>JSON.stringify([ref.environmentId,root.replace(/\/+$/,''),ref.threadId])
export function sessionFor(key) {
  const state=sessions.get(key) || { tabs:[],nav:[],byRepo:new Map(),mode:'code',last:null }
  sessions.delete(key)
  sessions.set(key,state)
  if (sessions.size>16) {
    const next=[...sessions].find(([,s])=>s!==state && !s.panel)
    if (next) sessions.delete(next[0])
  }
  return state
}

export function attachPanel(c) {
  const state=c.session
  state.panel=c
  if (state.wantPin) {
    const item=state.tabs.find(t=>t.id===state.wantPin)
    state.wantPin=null
    if (item) activate(state,item)
  }
  return ()=>{if(state.panel===c) state.panel=null}
}

export function publishTabs(c) {
  const state=c.session
  const active=state.mode==='pinned'?state.active:null
  if (state.published===state.tabs && state.selected===active && state.locked===c.writing) return
  state.published=state.tabs
  state.selected=active
  state.locked=c.writing
  changed()
}

function activate(state,tab) {
  const panel=state.panel
  if (!panel || panel.writing) return
  state.active=tab.id
  state.repo=tab.repo
  panel.setSearch(null)
  panel.show('pinned')
  panel.notify()
}

function nativeFile(state) {
  if(!state || state.locked) return
  state.wantPin=null
  if(state.panel) {
    state.panel.setSearch(null)
    state.panel.show('code')
  } else if (state.mode==='pinned') {
    state.mode='code'
    state.selected=null
    changed()
  }
}

function close(state,tab) {
  if (state.locked) return
  const selected=state.mode==='pinned' && state.active===tab.id
  const index=state.tabs.indexOf(tab)
  state.tabs=state.tabs.filter(v=>v!==tab)
  if (selected) {
    const next=state.tabs[Math.min(index,state.tabs.length-1)]
    if (next && state.panel) activate(state,next)
    else {
      state.active=null
      state.mode=tab.hash?'history':'local'
    }
  }
  state.panel?.notify()
  changed()
}

function Tab({R,state,tab,selected,open}) {
  const h=R.createElement
  const file=(tab.after || tab.before).split('/').at(-1)
  const ref=R.useRef(null)
  const version=tab.hash?.slice(0,7) || '工作区'
  const label=file+' · '+version
  R.useLayoutEffect(()=>{
    if (selected) ref.current?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[selected])
  const title=[tab.repo,tab.before!==tab.after && tab.before,tab.after || tab.before,
    (tab.parent || '空树')+' → '+(tab.hash || '工作区')].filter(Boolean).join('\n')
  return h('div',{className:'mt-history-tab',ref,'data-active-tab':selected,title,
    onAuxClick:e=>{if(e.button===1){e.preventDefault();close(state,tab)}}},
    h('button',{type:'button',role:'tab','aria-selected':selected,disabled:state.locked,onClick:open,'aria-label':label},
      h('svg',{width:14,height:14,viewBox:'0 0 16 16',fill:'none',stroke:'currentColor',strokeWidth:1.25,'aria-hidden':true},
        h('rect',{x:1,y:2,width:14,height:12,rx:2}),h('path',{d:'M8 2v12M3 8h3M10 8h3M11.5 6.5v3'})),
      h('span',null,file),h('small',null,version)),
    h('button',{type:'button','aria-label':'关闭 '+label,disabled:state.locked,onClick:()=>close(state,tab)},'×'))
}

export function useReviewTabs(R,props) {
  R.useSyncExternalStore(subscribe,snapshot)
  const bridge=props.myReview
  const state=bridge?.cwd && sessions.get(scope(bridge.ref,bridge.cwd))
  if (!state?.tabs.length) return null
  const current=props.surfaces.find(item=>item.id===props.activeSurfaceId)
  const files=!!current && !current.attachment && ['files','file'].includes(current.kind)
  const selected=files && state.mode==='pinned' ? state.active : null
  // props is the fresh local rest object in the pinned version's tab renderer.
  props.myReviewSelected=!!selected
  const original=props.onActivate
  props.onActivate=(surface,...args)=>{
    if (surface.kind==='file' || surface.kind==='files') nativeFile(state)
    original(surface,...args)
  }
  return state.tabs.map(tab=>R.createElement(Tab,{key:tab.id,R,state,tab,selected:selected===tab.id,
    open:()=>{
      if (state.locked) return
      if (files && state.panel?.onScreen) return activate(state,tab)
      state.wantPin=tab.id
      bridge.panels.getState().open(bridge.ref,'files')
    }}))
}
