import {read,write} from '../preferences.js'
import {CodeSlice,emphasis} from './preview.js'
import { flags } from '../options.js'
import { R,h,bar,icon,button,space,clip,glyph,keyboard,useRequest } from './ui.js'
import * as binding from './lua-local.js'
import { inspectBuffer,tokenAt } from './symbols.js'
import {offsetOf,lineWindow} from './lines.js'

const wordKey=(file,offset)=>file+'\0'+offset
const inputTarget=n=>n?.matches?.('[data-search-panel], [data-search-panel-overlay], [role="searchbox"], .mt-dialog, [role="treeitem"], .mt-field-input')
const scrollOf=c=>c.native?.querySelector('.file-preview-virtualizer')

export function rowPoint(row,node,column) {
  if (!row || !node || !row.contains(node)) return
  const range=row.ownerDocument.createRange()
  range.selectNodeContents(row)
  range.setEnd(node,column)
  return { row:Number(row.dataset.line)-1,col:range.toString().length }
}

function hit(event) {
  const row=event.composedPath().find(n=>n?.matches?.('[data-line]'))
  if (!row || !row.dataset.line) return
  const doc=row.ownerDocument
  const root=row.getRootNode()
  const p=doc.caretPositionFromPoint?.(event.clientX,event.clientY,{shadowRoots:root.host ? [root] : []})
  const point=rowPoint(row,p?.offsetNode,p?.offset)
  if (point) return point
  // Some webviews only return the host element for caretPositionFromPoint.
  const walk=doc.createTreeWalker(row,4)
  const range=doc.createRange()
  let col=0
  for (let node=walk.nextNode();node;node=walk.nextNode()) {
    range.selectNodeContents(node)
    const boxes=Array.from(range.getClientRects())
    if (boxes.some(b=>b.top<=event.clientY && b.bottom>=event.clientY && b.left<=event.clientX && b.right>=event.clientX)) {
      let low=0,high=node.length
      while (low<high) {
        const mid=(low+high)>>1
        range.setStart(node,mid)
        range.setEnd(node,mid+1)
        const box=range.getBoundingClientRect()
        if (box.bottom < event.clientY || (box.top<=event.clientY && box.left+box.width/2<event.clientX)) low=mid+1
        else high=mid
      }
      return {row:Number(row.dataset.line)-1,col:col+low}
    }
    col+=node.length
  }
}
function caret(c) {
  if (c.caret?.file===c.file && performance.now()-c.caret.at<150) return c.caret
  const editor=c.source?.editor?.current
  const selection=editor?.getViewState()?.selections?.[0]
  if (selection) return {row:selection.end.line,col:selection.end.character}
  if (c.caret?.file===c.file) return c.caret
}
export function sourcePosition(c) {
  if (!c.file || !c.native) return
  const scroller=scrollOf(c)
  if (!scroller) return
  const at=caret(c) || {row:Math.max(0,(c.props.revealLine||1)-1),col:0}
  return {file:c.file,row:at.row,col:at.col,top:scroller.scrollTop,left:scroller.scrollLeft}
}
export function cursorInput(c) {
  const current=c.current()
  const at=caret(c)
  if (!at || !current?.file?.endsWith('.lua') || typeof current.text!=='string') return
  const offset=offsetOf(current.text,at.row,at.col)
  const token=tokenAt(current.text,offset)
  if (!token) return
  return {file:current.file,source:current.text,offset:token.offset,dirty:c.getDirty()}
}
function selected(c) {
  const view=c.source?.editor?.current?.getViewState()
  if (view?.selections?.some(({start:a,end:b})=>a.line!==b.line || a.character!==b.character)) return true
  const sel=c.native.ownerDocument.getSelection()
  return sel && !sel.isCollapsed && !!sel.toString()
}
function focusCode(c) {
  const scroller=scrollOf(c)
  if (!scroller) return
  if (c.editing && c.source?.editor?.current) return c.source.editor.current.focus({preventScroll:true})
  if (!scroller.hasAttribute('tabindex')) scroller.tabIndex=-1
  scroller.focus({preventScroll:true})
}

export function CodeTools({c,active,openSettings}) {
  const buffer=c.source?.file===c.file && typeof c.source?.text==='string'
  const lua=flags.pinpoint && c.file?.endsWith('.lua') && buffer
  const toggle=()=>{
    if (c.props.selectedFilePending) return c.toast('等待 T3 保存完成后再切换')
    const mark=sourcePosition(c)
    c.cancel()
    if (mark) c.jump=mark
    c.edit(c.editing ? null : c.file)
  }
  c.toggleEdit=toggle
  function find(){
    const scroller=scrollOf(c)
    if (!scroller) return
    focusCode(c)
    keyboard(c.editing ? c.native.ownerDocument.activeElement : scroller)
  }
  return bar(
    icon('back','返回上一个代码位置',()=>{ const mark=c.session.nav.pop(); if(mark)c.open(mark,false) },
      {disabled:!c.session.nav.length || !active}),
    icon('find','文件内查找 ⌘ F',find,{disabled:!buffer}),
    space(),
    buffer && !c.editing && c.caret?.file===c.file &&
      h('span',{className:'mt-dim mt-position','aria-live':'polite',title:'最近定位的行和列'},
        'L'+(c.caret.row+1)+' · '+(c.caret.col+1)),
    lua && button('Pinpoint',()=>c.resolve?.(),{icon:'point',title:'查定义或引用 ⌘ Enter · ⌘ 单击',css:'mt-accent'}),
    buffer && c.source.canEdit && button(c.editing ? '编辑中 · 自动保存' : '只读 · 编辑',toggle,
      {icon:c.editing?'check':'edit',title:c.editing?'返回只读 · ⌘ / 行注释':'进入编辑会写入工作区，由 T3 自动保存',
      disabled:!!c.props.selectedFilePending,css:c.editing?'mt-active':''}),
    flags.pinpoint && icon('settings','Lua Pinpoint 设置',openSettings))
}

function saveHover(c,answer,input) {
  if (!answer.doc) return
  for (const offset of answer.docOffsets || [input.offset]) {
    c.hover.set(wordKey(input.file,offset),{...answer.doc,symbol:answer.symbol})
    if (c.hover.size>192) c.hover.delete(c.hover.keys().next().value)
  }
}
function readLocation(target,c) {
  return {file:target.file,row:target.row,col:target.col,expected:target.line,symbol:target.symbol ?? c.symbol}
}

export function Reader({c,active,viewKey,editing}) {
  const [answer,setAnswer]=R.useState(null)
  const [tip,setTip]=R.useState(null)
  const [working,setWorking]=R.useState('')
  const [hint,setHint]=R.useState(false)
  const source=c.source
  const enabled=flags.pinpoint && !!c.file?.endsWith('.lua')
  const current = source?.file===c.file && typeof source?.text==='string'
  function dismiss() {
    c.cancel()
    setAnswer(null)
    setWorking('')
    setHint(false)
    setTip(null)
  }
  const open=location=>{dismiss();c.open(readLocation(location,c))}
  async function resolve(){
    if (!enabled || !active) return
    const input=cursorInput(c)
    if (!input) return c.toast('请将光标放在 Lua 标识符上')
    dismiss()
    const ctrl=new AbortController()
    c.query=ctrl
    const current=()=>!ctrl.signal.aborted && c.query===ctrl && c.file===input.file && c.current()?.text===input.source
    let partial
    try {
      const token=inspectBuffer(binding,input.source,input.file,input.offset)
      if (!token) return c.toast('请选择 Lua 标识符')
      c.symbol=token.symbol
      if (token.confirmed?.length) {
        const lines=input.source.split(/\r?\n/)
        partial={...token,originRow:token.row,locations:token.confirmed.map(p=>({...p,file:input.file,line:lines[p.row]})),partial:true}
        setAnswer(partial)
      }
      if (!token.local) setWorking(token.symbol)
      const result=token.local || await c.request('lua/resolve',input,ctrl.signal)
      if (!current()) return
      saveHover(c,result,input)
      const limited=result.total>result.retained
      if (result.mode==='definition' && result.locations.length===1 && result.decision!=='confirm') {
        open(result.locations[0])
        if (limited) c.toast('已从 '+result.retained+' / '+result.total+' 个候选中定位')
      } else if (!result.locations.length && !limited) c.toast(result.mode==='references'?'当前范围内没有找到匹配引用':'没有确定的定义')
      else setAnswer({...result,originRow:token.row})
    } catch (error) {
      if (!current()) return
      if (partial) setAnswer({...partial,error:error.message})
      else c.toast(error.message)
    } finally {
      if (c.query===ctrl) {setWorking('');c.query=null}
    }
  }
  c.resolve=resolve

  R.useLayoutEffect(()=>{
    dismiss()
    if (!active || !current) return
    return ()=>c.cancel()
  },[active,viewKey,editing,source?.text])

  R.useLayoutEffect(()=>{
    if (!active || !current || c.jump?.file!==source.file) return
    const target=c.jump, win=c.native.ownerDocument.defaultView
    let frame,ticks=0
    const restore=()=>{
      if (target!==c.jump || !c.native) return
      const pane=scrollOf(c)
      const container=pane?.querySelector('diffs-container')
      const row=container?.shadowRoot?.querySelector('[data-line="'+(target.row+1)+'"]')
      if (!pane || !container?.shadowRoot || ticks<2 || (!row && !editing && target.top===undefined)) {
        if (++ticks<72) {frame=win.requestAnimationFrame(restore); return}
        c.jump=null
        if (target.symbol) c.toast('未能显示目标行 L'+(target.row+1)+'，请重新定位')
        return
      }
      const line=lineWindow(c.current()?.text,target.row,target.row)[0]
      if (line===undefined) { c.jump=null;return }
      if (target.symbol && line?.slice(target.col,target.col+target.symbol.length)!==target.symbol) {
        c.jump=null
        c.toast('目标已修改，请重新查询')
        return
      }
      if (target.top!==undefined) { pane.scrollTop=target.top; pane.scrollLeft=target.left || 0 }
      else if (row) {
        const r=row.getBoundingClientRect(), b=pane.getBoundingClientRect()
        if (r.top<b.top || r.bottom>b.bottom) row.scrollIntoView({block:'center',inline:'nearest'})
      }
      const col=Math.min(target.col,line.length)
      c.caret={file:target.file,row:target.row,col}
      const editor=c.source.editor.current
      if (editor) {
        const pos={line:target.row,character:col}
        editor.setSelections([{start:pos,end:pos,direction:0}])
      }
      c.flash?.cancel()
      if (row && target.top===undefined && c.cleared!==viewKey) c.flash=row.animate([{backgroundColor:'rgba(75,148,255,.26)'},{backgroundColor:'transparent'}],{duration:1100})
      focusCode(c)
      c.jump=null
      c.notify()
    }
    frame=win.requestAnimationFrame(restore)
    return ()=>win.cancelAnimationFrame(frame)
  },[active,current,viewKey,editing,c.jump,source?.text])
  R.useLayoutEffect(()=>{
    if (!active || !current || !c.native) return
    const container=c.native, win=container.ownerDocument.defaultView
    const abort=new win.AbortController()
    let hoverTimer, last
    const listen=(elem,type,fn,capture=true)=>elem.addEventListener(type,fn,{capture,signal:abort.signal})
    const stop=e=>{e.preventDefault();e.stopImmediatePropagation()}
    const hide=()=>{ clearTimeout(hoverTimer); last=null; setTip(null) }
    const inCode=e=>{
      const path=e.composedPath()
      if (!path.includes(container) || path.some(inputTarget)) return false
      return path.includes(scrollOf(c)) || e.target===c.source?.content?.current
    }
    listen(win,'keydown',e=>{
      if (e.isComposing || e.keyCode===229 || !active || !inCode(e)) return
      if (c.caret && !['Meta','Control','Enter'].includes(e.key)) c.caret.at=0
      if (e.key==='Escape' && (answer || working || hint || tip)) {stop(e);dismiss();return}
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      if ((e.key==='/' || e.code==='Slash') && !editing && c.source.canEdit) {
        stop(e);setHint(true);return
      }
      if (enabled && e.key==='Enter') {
        stop(e)
        if (!e.repeat && !selected(c)) void resolve()
      }
    })
    listen(win,'pointerdown',e=>{
      if (e.button!==0 || c.cleared===viewKey) return
      c.cleared=viewKey
      c.flash?.cancel()
      const root=scrollOf(c)?.querySelector('diffs-container')?.shadowRoot
      if (root && c.revealAttribute) {
        for (const node of root.querySelectorAll('['+c.revealAttribute+']')) node.removeAttribute(c.revealAttribute)
      }
    })
    listen(container,'pointerdown',e=>{
      hide()
      if (!inCode(e) || e.button!==0) return
      // A user's new click always takes priority over a late reveal or lookup.
      c.jump=null
      if (!enabled) return
      if (c.query || answer || working) dismiss()
      c.press={x:e.clientX,y:e.clientY,mod:e.metaKey||e.ctrlKey,point:hit(e)}
    })
    listen(win,'pointercancel',()=>{c.press=null})
    listen(win,'click',e=>{
      const before=c.press
      c.press=null
      if (!before?.point || !inCode(e) || e.button!==0 || Math.hypot(e.clientX-before.x,e.clientY-before.y)>4 || selected(c)) return
      c.caret={file:c.file,...before.point,at:performance.now()}
      if (!editing) c.notify()
      if (!editing) focusCode(c)
      if (before.mod && (e.metaKey||e.ctrlKey) && !e.shiftKey && !e.altKey) {
        stop(e)
        void resolve()
      }
    })
    listen(container,'pointermove',e=>{
      if (e.buttons || !enabled || !c.hover.size) return
      const loc=hit(e)
      if (!loc) return hide()
      if (last?.row===loc.row && last?.col===loc.col) return
      hide()
      last=loc
      const {clientX:x,clientY:y}=e
      hoverTimer=setTimeout(()=>{
        const source=c.current()?.text
        if (!source || !c.native) return
        const token=tokenAt(source,offsetOf(source,loc.row,loc.col))
        const entry=token && c.hover.get(wordKey(c.file,token.offset))
        if (entry?.symbol!==token?.symbol || !entry || selected(c)) return
        const rect=container.getBoundingClientRect()
        setTip({...entry,x:Math.max(4,Math.min(x-rect.left,rect.width-385)),y:Math.max(0,Math.min(y-rect.top+50,rect.height-145))})
      },270)
    })
    listen(container,'pointerleave',hide,false)
    listen(container,'scroll',hide)
    listen(container,'input',()=>{c.hover.clear();dismiss()})
    return ()=>{abort.abort();clearTimeout(hoverTimer)}
  },[active,current,viewKey,editing,!!answer,!!working,hint,!!tip])
  if (!active) return null
  return h(R.Fragment,null,
    hint && h('div',{className:'mt-dock'},bar(clip('进入编辑后可用 ⌘ /，改动会自动保存到工作区。','mt-grow'),
      button('进入编辑',()=>{setHint(false);c.toggleEdit()},{css:'mt-primary'}),icon('close','取消',dismiss))),
    working && !answer && h('div',{className:'mt-dock'},bar(glyph('point'),clip('正在查询 '+working,'mt-grow'),button('取消',dismiss))),
    answer && h(Results,{key:answer.originRow+":"+answer.symbol,c,answer,working,open,close:()=>{dismiss();focusCode(c)}}),
    tip && h('div',{className:'mt-tip',role:'tooltip',style:{left:tip.x,top:tip.y}},
      h('code',null,tip.signature),tip.comments && h('div',null,tip.comments)))
}

// The host virtualizes source rows. Measure the actual row (including wraps)
// and leave space to scroll even the last definition above the results.
function usePeek(c,originRow) {
  const dock=R.useRef(null)
  const drag=R.useRef(null)
  const [height,setHeight]=R.useState(()=>Math.min(900,Math.max(150,Number(read('peek-height')) || 238)))
  R.useLayoutEffect(()=>{
    const node=dock.current,pane=scrollOf(c)
    if (!node || !pane) return
    const win=node.ownerDocument.defaultView
    const frame=node.offsetParent
    let raf,tries=0,anchored=false
    const place=()=>{
      const row=pane.querySelector('diffs-container')?.shadowRoot?.querySelector('[data-line="'+(originRow+1)+'"]')
      if (!row) {
        if (!anchored && tries++<18) raf=win.requestAnimationFrame(place)
        node.style.visibility='hidden'
        return
      }
      const view=pane.getBoundingClientRect()
      const box=row.getBoundingClientRect()
      const size=Math.min(height,Math.max(0,view.height-box.height-6))
      pane.style.setProperty('--mt-peek-gap',(size+6)+'px')
      if (!anchored) {
        const extra=box.bottom+size+3-view.bottom
        if (extra>0) pane.scrollTop+=Math.ceil(extra)
        else if (box.top<view.top) pane.scrollTop+=Math.floor(box.top-view.top)
        anchored=true
      }
      const bottom=row.getBoundingClientRect().bottom
      node.style.visibility=bottom<view.top || bottom>view.bottom ? 'hidden':''
      node.style.top=(bottom-frame.getBoundingClientRect().top)+'px'
      node.style.height=Math.max(0,Math.min(size,view.bottom-bottom))+'px'
    }
    const refresh=()=>{
      win.cancelAnimationFrame(raf)
      raf=win.requestAnimationFrame(place)
    }
    pane.classList.add('mt-peeking')
    place()
    const observer=new win.ResizeObserver(refresh)
    observer.observe(pane)
    pane.addEventListener('scroll',refresh)
    return ()=>{
      win.cancelAnimationFrame(raf)
      pane.removeEventListener('scroll',refresh)
      observer.disconnect()
      pane.classList.remove('mt-peeking')
      pane.style.removeProperty('--mt-peek-gap')
    }
  },[originRow,height])
  const grip={
    className:'mt-grip',role:'separator','aria-label':'调整引用窗口高度','aria-orientation':'horizontal',
    title:'向下拖动调整高度 · 双击恢复默认高度',
    onPointerDown:e=>{
      if (e.button!==0) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      const rect=dock.current.getBoundingClientRect()
      drag.current={y:e.clientY,initial:rect.height,max:Math.min(900,scrollOf(c).getBoundingClientRect().bottom-rect.top)}
    },
    onPointerMove:e=>{
      const d=drag.current
      if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return
      if (e.clientY>d.y) setHeight(Math.round(Math.min(d.max,d.initial+e.clientY-d.y)))
    },
    onLostPointerCapture:()=>{
      if (drag.current) write('peek-height',String(height))
      drag.current=null
    },
    onDoubleClick:()=>{setHeight(238);write('peek-height',null)}
  }
  return {dock,grip}
}

function referenceLine(hit,symbol) {
  // Keep the exact identifier, even in e.g. self.cacheLevelId = levelId.
  const prefix=hit.line.slice(0,hit.col)
  const indent=prefix.length-prefix.trimStart().length
  const start=Math.max(indent,hit.col-48)
  const source=hit.line.slice(start,hit.col+symbol.length+80).trimEnd()
  return emphasis(source,symbol,hit.col-start)
}

const locationId=p=>p.file+':'+p.row+':'+p.col
function Results({c,answer,working,open,close}) {
  const {locations,symbol,originRow}=answer
  const {dock,grip}=usePeek(c,originRow)
  const list=R.useRef(null)
  const uid=R.useId()
  const [chosen,pick]=R.useState(null)
  const at=Math.max(0,locations.findIndex(p=>locationId(p)===chosen))
  const selected=locations[at]
  const local=selected?.file===c.file
  const other=useRequest(!selected || local ? null : JSON.stringify([selected.file,selected.row,selected.col,symbol]),
    signal=>c.request('lua/excerpt',{file:selected.file,row:selected.row,col:selected.col,symbol},signal))
  const first=local ? Math.max(0,selected.row-30) : other.data?.first
  const source=local ? c.current()?.text : null
  const lines=R.useMemo(()=>local ? lineWindow(source,first,selected.row+30) : other.data?.lines,
    [local,source,first,selected?.row,other.data])
  const limited=answer.total>answer.retained
  const head=answer.mode==='definition' ? '选择定义' : '引用'
  const state=answer.partial ? working ? '本文件已确认 · 正在检索跨文件调用' : '仅当前文件 · '+answer.error :
    answer.decision==='confirm' ? '低置信度，需选择' : limited ? '候选范围 '+answer.retained+'/'+answer.total :
    answer.cache==='disk'?'磁盘缓存':answer.cache==='memory'?'内存缓存':answer.decision==='lexical'?'当前作用域':answer.sent?'模型筛选':'本地校验'
  const focus=()=>list.current?.focus({preventScroll:true})
  R.useLayoutEffect(focus,[])
  R.useLayoutEffect(()=>{
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[at,selected?.file,selected?.row])
  const onKeyDown=e=>{
    if (e.nativeEvent.isComposing || e.keyCode===229 || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key==='Escape') close()
    else if (e.key==='Enter' && selected && !e.target.closest('.mt-bar')) open(selected)
    else if (locations.length && ['ArrowDown','ArrowUp'].includes(e.key)) {
      const next=(at+locations.length+(e.key==='ArrowDown'?1:-1))%locations.length
      pick(locationId(locations[next]))
      focus()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  return h('div',{className:'mt-dock mt-refs',ref:dock,onKeyDownCapture:onKeyDown},
    bar(h('strong',null,head+' · '+symbol+' ('+locations.length+')'),clip(state,'mt-dim mt-grow'),icon('close','关闭查询',close)),
    h('div',{className:'mt-peek'},
      h(CodeSlice,{file:selected?.file,lines,first,row:selected?.row,col:selected?.col,width:symbol.length,
        message:other.error || (!selected?'没有匹配结果':null)}),
      h('div',{className:'mt-results',ref:list,tabIndex:0,role:'listbox','aria-label':head,
        'aria-activedescendant':selected?uid+'-'+at:undefined},locations.map((hit,i)=>
        button(h(R.Fragment,null,clip((hit.recommended?'推荐 · ':'')+hit.file+':'+(hit.row+1)),
          h('span',{className:'mt-clip mt-dim'},referenceLine(hit,symbol))),
          ()=>{pick(locationId(hit));focus()},{key:locationId(hit),id:uid+'-'+i,role:'option',tabIndex:-1,'aria-selected':at===i,
            onDoubleClick:()=>open(hit),css:'mt-location',title:hit.file+' · 双击打开'})))),
    h('div',grip))
}
