import {R,h,button,icon,clip,leaf,bar,space,glyph,select as dropdown,useRequest} from './ui.js'
import {read,write} from '../preferences.js'
import {CodeSlice,emphasis} from './preview.js'

const historyKey=c=>'recent-files:'+JSON.stringify([c.props.environmentId,c.root])
function history(c) {
  try {
    const value=JSON.parse(read(historyKey(c)))
    if (Array.isArray(value)) return value.filter(v=>Array.isArray(v) && typeof v[0]==='string' &&
      v[0].length<4096 && Number.isInteger(v[1])).slice(0,80)
  } catch {}
  return []
}
function recent(c) {
  // Consecutive renders do not count as opens. Rank with both recency and use.
  return history(c).map(([file,n],index)=>({file,score:Math.min(12,n)*3-index}))
    .sort((a,b)=>b.score-a.score).map(v=>v.file)
}
export function rememberFile(c,file) {
  if (!file || file.startsWith('/') || file.includes('\0')) return
  const items=history(c)
  if (items[0]?.[0]===file) return
  const count=items.find(([path])=>path===file)?.[1] || 0
  write(historyKey(c),JSON.stringify([[file,Math.min(100,count+1)],...items.filter(([path])=>path!==file)].slice(0,80)))
}

function Preview({c,item,query}) {
  const key=item && JSON.stringify([item.file,item.line])
  const result=useRequest(key,signal=>c.request('snippet',{file:item.file,line:item.line},signal))
  if (!item) return h('div',{className:'mt-empty'},'选择匹配项预览源码')
  return h(CodeSlice,{file:item.file,first:result.data?.first,lines:result.data?.lines,row:item.line-1,
    col:item.col-1,width:query.length,message:result.error,caption:true})
}

const directory=file=>file.slice(0,Math.max(0,file.lastIndexOf('/')))
const signature=hit=>hit.file+'\0'+(hit.line || 0)

// The group heading belongs to the first match in a file. Keep offsets for
// keyboard navigation, but mount React rows only around the visible range.
export function resultLayout(matches,files) {
  let height=0
  const rows=matches.map((item,i)=>{
    const group=!files && item.file!==matches[i-1]?.file
    const top=height
    height+=(group?32:0)+(files?32:24)
    return {top,group,end:height}
  })
  return {rows,height}
}

function Results({matches,files,uid,at,query,list,select,open,name,more}) {
  const [view,measure]=R.useState({top:0,height:640})
  const layout=R.useMemo(()=>resultLayout(matches,files),[matches,files])
  const recent=files && !query
  const offset=recent?28:0
  const active=layout.rows[at]
  R.useLayoutEffect(()=>{
    const node=list.current
    const resize=new ResizeObserver(()=>measure({top:node.scrollTop,height:node.clientHeight}))
    resize.observe(node)
    return ()=>resize.disconnect()
  },[])
  R.useLayoutEffect(()=>{
    if (!active) return
    const node=list.current
    const top=active.top+offset,bottom=active.end+offset+10
    if (node.scrollTop>top) node.scrollTop=top
    else if (node.scrollTop+node.clientHeight<bottom) node.scrollTop=bottom-node.clientHeight
    if (view.top!==node.scrollTop) measure({top:node.scrollTop,height:node.clientHeight})
  },[at,active?.top,active?.end,offset])
  function render(item,index) {
    const {top,group}=layout.rows[index]
    const chosen=at===index,title=item.file+(item.line?':'+item.line:'')
    const props={id:uid+'-'+index,type:'button',role:'option',tabIndex:-1,'aria-selected':chosen,
      'aria-posinset':index+1,'aria-setsize':matches.length,title,
      onMouseDown:e=>e.preventDefault(),onClick:()=>files?open(item):select(index),
      onDoubleClick:()=>{if(!files) open(item)}}
    const row=files ? h('button',{...props,className:'mt-find-file'},glyph('code'),
      h('b',null,emphasis(leaf(item.file),query)),clip(directory(item.file),'mt-dim mt-grow',item.file),
      chosen && h('small',null,'↵')) :
      h('button',{...props,className:'mt-find-hit'},h('span',{className:'mt-dim'},item.line),
        h('span',null,emphasis(item.excerpt,query)))
    return h('div',{key:signature(item),style:{position:'absolute',top,left:0,right:0}},
      group && h('div',{className:'mt-find-group',title:item.file},
        glyph('code'),h('b',null,leaf(item.file)),clip(directory(item.file),'mt-dim mt-grow',item.file)),row)
  }
  const rows=[]
  const start=view.top-offset-144,end=view.top+view.height+144
  for(let i=0;i<layout.rows.length && layout.rows[i].top<end;i++) {
    if (layout.rows[i].end>=start) rows.push(render(matches[i],i))
  }
  return h('div',{className:'mt-find-results',id:uid,ref:list,role:'listbox','aria-label':name+'结果',
    onScroll:e=>measure({top:e.currentTarget.scrollTop,height:e.currentTarget.clientHeight})},
    recent && h('div',{className:'mt-recents mt-dim',style:{height:offset}},matches.length?'最近和常用文件':'输入文件名或部分路径'),
    h('div',{style:{position:'relative',height:layout.height}},rows),
    more && button('显示更多匹配',more,{css:'mt-accent'}))
}

export function Finder({c,search,onClose}) {
  const files=search.kind==='file'
  const [query,type]=R.useState(search.initial ?? (files?'':c.session.lastText || ''))
  const [filter,setFilter]=R.useState(files?'all':c.session.searchFilter || 'all')
  const [found,set]=R.useState({})
  const [active,select]=R.useState(0)
  const [refresh,renew]=R.useReducer(n=>n+1,0)
  const [limit,extend]=R.useState(160)
  const input=R.useRef(null),list=R.useRef(null),initial=R.useRef(null)
  const enter=R.useRef(null),requested=R.useRef(0)
  const scope=JSON.stringify([search.kind,query,filter,refresh])
  const key=scope+':'+limit
  const state=key===found.key ? found : found.scope===scope ? {matches:found.matches} : {}
  const {matches=[],limited,partial,error}=state
  const busy=(files || !!query.trim()) && !state.complete
  const at=Math.min(active,Math.max(0,matches.length-1))
  const current=matches[at]
  const name=files?'快速打开文件':'全局搜索'
  const uid=R.useId()
  R.useLayoutEffect(()=>{
    const doc=input.current.ownerDocument
    initial.current=doc.activeElement
    return ()=>{if(initial.current?.isConnected) initial.current.focus({preventScroll:true})}
  },[])
  R.useLayoutEffect(()=>{
    if (search.initial!=null) type(search.initial)
    input.current.focus({preventScroll:true})
    input.current.select()
  },[search.rev])
  R.useEffect(()=>{
    if (!files && !query.trim()) {set({});return}
    const ctrl=new AbortController()
    const timer=setTimeout(async()=>{
      const {signal}=ctrl
      const params={kind:search.kind,query,filter,limit}
      if (files) {
        params.recent=recent(c)
        params.refresh=requested.current!==refresh
        requested.current=refresh
      }
      // Keep the existing matches visible while extending the limit. Never
      // append an overlapping scan to them or send a second copy over HTTP.
      const received=[]
      let frame
      const partial=rows=>{
        received.push(...rows)
        if (frame || signal.aborted || received.length<=matches.length) return
        frame=requestAnimationFrame(()=>{
          frame=null
          if (!signal.aborted) set({key,scope,matches:received.slice()})
        })
      }
      try {
        const result=await c.request('search',params,signal,files ? undefined : partial)
        if (!signal.aborted) set({key,scope,matches:received,...result,complete:true})
      } catch(e) {
        if (!signal.aborted) set({key,scope,matches:received.length?received:matches,error:e.message,complete:true})
      } finally { if(frame) cancelAnimationFrame(frame) }
    }, files ? (query?45:0) : 95)
    return ()=>{clearTimeout(timer);ctrl.abort()}
  },[key])
  R.useLayoutEffect(()=>{
    if (current && enter.current===key) {
      enter.current=null
      open(current)
    }
  },[at,key,current?.file,current?.line])
  function open(item) {
    if (!item) return
    onClose()
    c.open({file:item.file,row:(item.line || 1)-1,col:(item.col || 1)-1})
  }
  function reset() {
    select(0)
    enter.current=null
    extend(160)
    if(list.current) list.current.scrollTop=0
  }
  function keys(e) {
    if (e.nativeEvent.isComposing || e.keyCode===229) return
    if (e.key==='Escape') onClose()
    else if (e.target.tagName==='SELECT' || e.target.closest('.mt-bar button')) return
    else if (e.key==='Enter') {
      if (current) open(current)
      else if (busy && query.trim()) enter.current=key
    } else if (e.key==='ArrowDown' || e.key==='ArrowUp') {
      enter.current=null
      const n=active+(e.key==='ArrowUp'?-1:1)
      select(matches.length ? (n+matches.length)%matches.length : Math.max(0,n))
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const status=error || (!files && !query.trim()?'输入内容搜索整个工作区':
    (matches.length?(limited?'前 ':'')+matches.length+(files?' 个文件':' 处匹配'):busy?'':'未找到结果')+
    (busy ? (matches.length?' · ':'')+'正在搜索…':'')+(partial?' · 部分路径无法读取':''))
  return h('div',{className:'mt-scrim mt-find-layer'+(files?' mt-quick':''),
    onMouseDown:e=>{if(e.target===e.currentTarget) onClose()}},
    h('section',{className:'mt-dialog mt-finder',role:'dialog','aria-label':name,'aria-modal':true,onKeyDown:keys},
      bar(glyph(files?'folder':'find'),h('input',{ref:input,type:'search',value:query,autoComplete:'off',spellCheck:false,
        'aria-label':files?'搜索文件名':'搜索文件内容',placeholder:files?'按文件名或路径打开文件':'搜索整个工作区',
        'aria-controls':uid,'aria-activedescendant':current?uid+'-'+at:undefined,
        maxLength:240,className:'mt-field-input mt-grow',onChange:e=>{
          reset()
          type(e.target.value)
          if(!files) c.session.lastText=e.target.value
        }}),
        !files && dropdown(filter,[['all','全部类型'],['code','常用源码'],['lua','仅 Lua']],value=>{
          reset();c.session.searchFilter=value;setFilter(value);input.current.focus()
        },'搜索文件类型'),
        icon('fetch','刷新搜索',()=>{reset();renew();input.current.focus()}),
        icon('close','关闭搜索',onClose)),
      h('div',{className:'mt-find-main'},
        h(Results,{matches,files,uid,at,query,list,select,open,name,
          more:limited && limit<1600 && (()=>{
            input.current.focus({preventScroll:true})
            extend(Math.min(1600,limit+320))
          })}),
        !files && h(Preview,{c,item:current,query})),
      bar(clip(status,'mt-dim mt-grow'),h('small',null,files?'↑ ↓ 选择　↵ 打开':'单击预览　↑ ↓ 选择　双击或 ↵ 打开'))))
}
