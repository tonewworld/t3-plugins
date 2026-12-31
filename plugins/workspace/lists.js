import {commitGraph,rowHeight,strokePaths,palette,laneX,graphWidth} from './graph.js'
import {R,h,clip,space,glyph,leaf,short,badge,button} from './ui.js'

export function VirtualRows({memory,count,render,selected,choose,confirm,tail,name,loading,more,columns,context}) {
  const scroll=R.useRef(null)
  const height=rowHeight
  const [view,set]=R.useState(()=>({row:Math.floor((memory.scroll||0)/height),visible:8}))
  const first=Math.max(0,Math.min(count-1,view.row-5))
  const end=Math.min(count,view.row+view.visible+6)
  function measure(pane) {
    const row=Math.floor(pane.scrollTop/height),visible=Math.ceil(pane.clientHeight/height)
    set(old=>old.row===row && old.visible===visible ? old : {row,visible})
  }
  R.useLayoutEffect(()=>{
    const pane=scroll.current
    const onResize=()=>measure(pane)
    pane.scrollTop=memory.scroll || 0
    const watcher=new ResizeObserver(onResize)
    watcher.observe(pane)
    onResize()
    return ()=>watcher.disconnect()
  },[memory])
  const keys=e=>{
    if (!count || e.nativeEvent.isComposing || e.keyCode===229 || e.metaKey || e.ctrlKey || e.altKey) return
    let n=selected
    if (context && selected>=0 && (e.key==='ContextMenu' || (e.shiftKey && e.key==='F10'))) {
      const target=scroll.current.querySelector('[aria-selected=true]')
      if (!target) return
      e.preventDefault()
      const box=target.getBoundingClientRect()
      context(selected,box.left+36,box.bottom)
      return
    }
    if (e.key==='ArrowUp') n=Math.max(0,n-1)
    else if (e.key==='ArrowDown') n=Math.min(count-1,n+1)
    else if (e.key==='Enter' && n>=0) {e.preventDefault();confirm?.(n);return}
    else return
    e.preventDefault()
    choose(n)
    const pane=scroll.current
    if (n*height<pane.scrollTop) pane.scrollTop=n*height
    if ((n+1)*height>pane.scrollTop+pane.clientHeight) pane.scrollTop=(n+1)*height-pane.clientHeight
  }
  return h('div',{className:'mt-vlist',role:'listbox','aria-label':name,ref:scroll,tabIndex:0,onKeyDown:keys,
    onScroll:e=>{ const pane=e.currentTarget; memory.scroll=pane.scrollTop
      measure(pane)
      if (more && !loading && pane.scrollHeight-pane.scrollTop-pane.clientHeight<100) more()
    }},
    h('div',{style:{height:count*height,position:'relative',
      ...(columns?{minWidth:'calc(215px + '+columns+' * var(--mt-step))','--mt-cols':columns}:null)}},
      Array.from({length:Math.max(0,end-first)},(_,k)=>{
        const i=first+k
        return h('div',{className:'mt-row',tabIndex:-1,role:'option',key:i,'aria-selected':selected===i,
          style:{top:i*height,height},onClick:()=>choose(i),
          onContextMenu:context ? e=>{
            e.preventDefault()
            e.stopPropagation()
            context(i,e.clientX,e.clientY)
          }:undefined,onDoubleClick:()=>confirm?.(i)},render(i))
      })),tail)
}

// Compress only directories with a single child, retaining expand/collapse at actual branches.
export function tree(files,collapsed) {
  const node = () => ({dirs:new Map(),items:[]})
  const root=node(), rows=[]
  for (const file of files) {
    const parts=(file.after || file.before).split('/')
    parts.pop()
    let folder=root
    for (const key of parts) {
      if (!folder.dirs.has(key)) folder.dirs.set(key,node())
      folder=folder.dirs.get(key)
    }
    folder.items.push(file)
  }
  const visit=(parent,trail,depth)=>{
    for (let [dir,child] of parent.dirs) {
      while (!child.items.length && child.dirs.size===1) {
        const [part,next]=child.dirs.entries().next().value
        dir+='/'+part
        child=next
      }
      const full=trail+dir
      const folded=collapsed.has(full)
      rows.push({dir,full,depth,folded})
      if (!folded) visit(child,full+'/',depth+1)
    }
    for (const file of parent.items) rows.push({file,depth})
  }
  visit(root,'',0)
  return rows
}

export function FileRows({memory,files,current,choose,pin}) {
  const [collapsed,set]=R.useState(()=>new Set())
  const rows=R.useMemo(()=>tree(files,collapsed),[files,collapsed])
  const toggle=name=>{
    const next=new Set(collapsed)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    set(next)
  }
  const each=(i,pinning)=>{
    const row=rows[i]
    if (row.file) (pinning?pin:choose)(row.file)
    else if (!pinning) toggle(row.full)
  }
  return h(VirtualRows,{memory,count:rows.length,selected:rows.findIndex(r=>r.file===current),name:'变更文件',
    choose:i=>each(i,false),confirm:i=>each(i,true),render:i=>{
      const {dir,depth,full,folded,file}=rows[i]
      const indent=h('span',{style:{width:Math.min(84,depth*13),flexShrink:0}})
      if (dir) return h(R.Fragment,null,indent,glyph(folded?'right':'down'),glyph('folder'),clip(dir,'mt-grow',full))
      const path=file.after || file.before
      const renamed=file.before && file.after && file.before!==file.after
      const name=renamed?leaf(file.before)+' → '+leaf(file.after):leaf(path)
      return h(R.Fragment,null,indent,h('span',{className:'mt-status mt-s-'+file.status},file.status),
        clip(name,'mt-grow',renamed?file.before+' → '+file.after:path),
        file.binary ? badge('二进制') : h(R.Fragment,null,
          file.added!=null && h('span',{className:'mt-green mt-mono'},'+'+file.added),
          file.removed!=null && h('span',{className:'mt-red mt-mono'},'−'+file.removed)))
    }})
}

const date=stamp=>new Date(stamp*1000).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})
function GraphRow({node,commit,head}) {
  const merge=commit.parents.length>1
  const width=graphWidth(node.span)
  const tint=palette[node.lane%palette.length]
  const info=!commit.parents.length ? '初始提交':merge?'合并提交':'提交'
  const title=(head?'当前 · ':'')+info+' '+short(commit.hash)+
    (commit.parents.length?'\\n父提交 '+commit.parents.map(short).join(' · '):'')
  return h('span',{className:'mt-graph',style:{width:'calc('+node.span+' * var(--mt-step))'},
    title,'aria-label':title,role:'img','data-lane':node.lane},
    h('svg',{height:rowHeight,width:'100%',viewBox:'0 0 '+width+' '+rowHeight,preserveAspectRatio:'none',
      fill:'none',strokeWidth:1.8,'aria-hidden':true},
      [...strokePaths(node)].map(([stroke,d])=>h('path',{key:stroke,stroke,d,vectorEffect:'non-scaling-stroke'}))),
    h('i',{className:'mt-node'+(merge?' mt-merge':'')+(head?' mt-head':''),
      style:{left:(100*laneX(node.lane)/width)+'%',color:tint}}))
}

export function Commits({rows,git,selected,choose,memory,more,loading,error,filtered,context}) {
  const graph=R.useMemo(()=>commitGraph(rows,filtered),[rows,filtered])
  const refMap=R.useMemo(()=>{
    const map=new Map()
    for (const r of git.refs) {
      if (r.ref===git.branch) continue
      if (!map.has(r.hash)) map.set(r.hash,[])
      map.get(r.hash).push(r.ref.replace(/^refs\/(heads|remotes)\//,''))
    }
    return map
  },[git])
  return h(VirtualRows,{memory,name:'提交列表',columns:graph.columns,context,count:rows.length,selected:rows.indexOf(selected),choose:i=>choose(rows[i]),
    tail:error ? h('div',{className:'mt-issue'},error) : more ? button(loading?'正在读取…':'加载下一页',more,{css:'mt-load',disabled:loading}) : null,
    loading,more,render:i=>{
      const row=rows[i],refs=refMap.get(row.hash)
      const current=row.hash===git.head
      const branch=git.branch?.replace(/^refs\/heads\//,'')
      return h(R.Fragment,null,h(GraphRow,{node:graph.nodes[i],commit:row,head:current}),
        current && h('span',{className:'mt-badge mt-tip-ref mt-clip',title:'当前 · '+(branch || 'HEAD')},'✓ '+(branch || 'HEAD')),
        refs && h('span',{className:'mt-badge mt-wide mt-clip',title:refs.join('\n')},refs[0]+(refs.length>1?' +'+(refs.length-1):'')),
        clip(row.title || '（无说明）','mt-grow'),clip(row.author,'mt-author mt-dim'),
        clip(short(row.hash),'mt-mono mt-hash',row.hash),clip(date(row.at),'mt-date mt-dim',new Date(row.at*1000).toLocaleString()))
    }})
}

export function Resize({memory,name,initial,children}) {
  const [height,set]=R.useState(memory.height || 0)
  const start=R.useRef(null)
  const resize=next=>{ memory.height=Math.max(75,Math.min(740,next));set(memory.height) }
  return h(R.Fragment,null,h('div',{className:'mt-zone',style:{height:height || initial}},children),
    h('div',{role:'separator','aria-label':name,'aria-orientation':'horizontal',className:'mt-grip',tabIndex:0,
      onPointerDown:e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)
        start.current={height:e.currentTarget.previousElementSibling.offsetHeight,y:e.clientY}},
      onPointerMove:e=>{ if (start.current) resize(start.current.height+e.clientY-start.current.y) },
      onLostPointerCapture:()=>{start.current=null},onDoubleClick:()=>{memory.height=0;set(0)},
      onKeyDown:e=>{if (['ArrowDown','ArrowUp'].includes(e.key)) { e.preventDefault(); resize(e.currentTarget.previousElementSibling.offsetHeight+(e.key==='ArrowDown'?18:-18)) }}}))
}
