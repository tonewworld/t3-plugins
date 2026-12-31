import connection from './connection.js'

export let R
export const h = (...args) => R.createElement(...args)
export const leaf = path => path?.split('/').at(-1) || ''
export const short = id => id?.slice(0,8) || ''
export const label = ref => ref?.replace(/^refs\/(heads|remotes)\//,'') || ''
export const sourcePath = (root,path) => path?.startsWith(root+'/') ? path.slice(root.length+1) : path?.replace(/^\.\//,'')
export const address = (root,repo,file) => sourcePath(root,repo+'/'+file)
export const basename = file => leaf(file.after || file.before)
export const clip = (text,className='',title=text) => h('span',{className:'mt-clip '+className,title},text)
export const space = () => h('span',{className:'mt-spacer'})
export const bar = (...children) => h('div',{className:'mt-bar'},...children)
export const note = (text,extra=null) => h('div',{className:'mt-empty',role:'status'},text,extra)
export const field = (name,control,sub) => h('label',{className:'mt-field'},h('span',null,name),control,sub && h('small',null,sub))

export function setReact(react) { R=react }
export function style(doc) {
  if (doc.getElementById('mt-workspace-style')) return
  const link=doc.createElement('link')
  link.rel='stylesheet'
  link.id='mt-workspace-style'
  link.href=new URL('./workspace.css',import.meta.url).href
  doc.head.append(link)
}
export function button(text,onClick,opts={}) {
  const { css='',icon, ...props } = opts
  return h('button',{ type:'button',className:'mt-btn '+css,onClick,...props },icon && glyph(icon),text)
}
export function icon(id,title,fn,opts={}) {
  return button(null,fn,{icon:id,title,'aria-label':title,...opts})
}
export function select(value,items,onChange,title,opts={}) {
  return h('select',{className:'mt-field-input',value:value ?? '',title,'aria-label':title,
    onChange:e=>onChange(e.target.value), ...opts},
  items.map(([v,label,disabled])=>h('option',{key:v,value:v,disabled},label)))
}
export const badge = (s,cls='') => h('span',{className:'mt-badge '+cls},s)
export function keyboard(target,shiftKey=false) {
  const win = target.ownerDocument.defaultView
  target.focus({preventScroll:true})
  target.dispatchEvent(new win.KeyboardEvent('keydown',{key:'f',code:'KeyF',keyCode:70,which:70,metaKey:true,
    shiftKey,bubbles:true,cancelable:true,composed:true}))
}

const paths = {
  code:'M7 7l-5 5 5 5m10-10 5 5-5 5M14 3l-4 18',
  diff:'M3 4h18v16H3zM12 4v16M5 12h5m4 0h5m-2.5-2.5v5',
  history:'M3 5v5h5M3.4 10a9 9 0 1 1 1 7M12 7v5l3 2',
  branch:'M6 3v12m3 3c6 0 9-3 9-9M3 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M15 6a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  fetch:'M20 11a8 8 0 0 0-14-4L3 10M3 4v6h6M4 13a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
  pull:'M12 3v13m-5-5 5 5 5-5M4 16v4h16v-4',
  push:'M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4',
  close:'M6 6l12 12M18 6 6 18', back:'M20 12H4l7-7m-7 7 7 7',
  find:'M16 16l5 5M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0',
  drop:'M4 6h16M10 10v7m4-7v7M6 6l1 15h10l1-15M9 6V3h6v3',
  panel:'M3 4h18v16H3zM8 4v16',down:'M6 9l6 6 6-6',right:'M9 6l6 6-6 6',
  edit:'M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  settings:'M3 6h5m5 0h8M3 18h10m5 0h3M10.5 3a3 3 0 1 0 0 6 3 3 0 1 0 0-6M15.5 15a3 3 0 1 0 0 6 3 3 0 1 0 0-6',
  open:'M14 3h7v7m0-7-10 10m-1-8H4v15h15v-6',
  quote:'M4 4h16v13H9l-5 4zM8 9h8M8 13h5',
  undo:'M3 4v7h7M3 11l4-4a8 8 0 1 1 2 12',
  pick:'M12 21V4m-6 6 6-6 6 6M3 17h18',plus:'M4 12h16M12 4v16',
  pin:'M14 3l7 7-3 1-4 5-1 4-9-9 4-1 5-4zM9 15l-6 6',
  box:'M4 6l8-4 8 4v12l-8 4-8-4zM4 6l8 5 8-5M12 11v11',
  check:'M4 12l5 5L20 6',folder:'M3 6h7l2 2h9v11H3z',
  point:'M4 12h4m8 0h4M12 4v4m0 8v4M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0'
}
export function glyph(id) {
  return h('svg',{'aria-hidden':true,className:'mt-svg',viewBox:'0 0 24 24'},h('path',{d:paths[id]}))
}

export function Modal({title,children,onClose,locked=false,focus}) {
  const dialog=R.useRef(null)
  R.useLayoutEffect(()=>{
    const node=dialog.current
    const doc=node.ownerDocument
    const last=doc.activeElement
    const dest=focus && node.querySelector(focus)
    ;(dest || node).focus({preventScroll:true})
    return ()=>{ if(last?.isConnected) last.focus({preventScroll:true}) }
  },[])
  const keys=e=>{
    if (e.nativeEvent.isComposing || e.keyCode===229) return
    if (e.key==='Escape') { e.stopPropagation(); e.preventDefault(); if (!locked) onClose() }
    if (e.key==='Tab') {
      const nodes=[...dialog.current.querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter(n=>!n.disabled)
      if (!nodes.length) return e.preventDefault()
      const index=nodes.indexOf(e.target)
      if (index<0 || (e.shiftKey ? index===0 : index===nodes.length-1)) {
        e.preventDefault()
        nodes[e.shiftKey ? nodes.length-1 : 0]?.focus()
      }
    }
  }
  return h('div',{className:'mt-scrim',onMouseDown:e=>{ if (e.target===e.currentTarget && !locked) onClose() }},
    h('div',{className:'mt-dialog',role:'dialog',tabIndex:-1,'aria-modal':true,'aria-label':title,ref:dialog,onKeyDown:keys},
      h('div',{className:'mt-bar'},h('strong',null,title),space(),icon('close','关闭',onClose,{disabled:locked})),children))
}

export function client(root,environmentId,getGuard) {
  const view = crypto.randomUUID()
  return async function request(op,params={},signal,progress) {
    const {read,write,model,busy,pending}=getGuard()
    if (!read || (op==='lua/resolve' && !model)) throw Object.assign(new Error('当前会话无权执行此操作'),{code:'AUTH'})
    const changing=op==='preview'||op==='confirm'
    if (changing && !write) throw new Error('当前会话没有版本控制写入权限')
    if (changing && busy) throw new Error('当前工作树有正在执行的任务，完成后再操作')
    if (changing && pending) throw new Error('请等待工作区文件保存完成')
    let response, result
    try {
      response=await fetch('http://127.0.0.1:'+connection.port+'/v1/'+op,{
        method:'POST',credentials:'omit',redirect:'error',mode:'cors',signal,cache:'no-store',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+connection.token,
          'X-My-T3-Client':'desktop-v1'},
        body:JSON.stringify({...params,root,environmentId,view,...(progress ? {stream:true}:{}),...(changing ? {busy,pending} : {})})
      })
    } catch {
      signal?.throwIfAborted()
      throw new Error(op==='confirm' ? '连接中断，请先刷新核对 Git 状态，避免重复执行' : '本机工作区服务未连接，请检查安装或重新加载 T3')
    }
    if (response.status===403) throw Object.assign(new Error('本机授权失效，请重新加载工作区'),{code:'AUTH'})
    if (response.status===413) throw new Error('请求过大，请先保存未保存的文件')
    if (response.status===429) throw new Error('工作区请求较多，请稍后重试')
    try {
      if (progress && response.headers.get('content-type')?.includes('application/x-ndjson')) {
        let tail=''
        const decoder=new TextDecoder()
        const reader=response.body.getReader()
        for (;;) {
          const {done,value}=await reader.read()
          if (done) break
          const lines=(tail+decoder.decode(value,{stream:true})).split('\n')
          tail=lines.pop()
          for (const line of lines) {
            const row=JSON.parse(line)
            if (row.v===1 && Array.isArray(row.matches)) progress(row.matches)
          }
        }
        result=JSON.parse(tail+decoder.decode())
      } else result=await response.json()
    } catch { signal?.throwIfAborted(); throw new Error('无法读取服务答复，请刷新核对状态') }
    if (result.v!==1) throw new Error('服务与前端版本不同，请重新加载')
    if (result.error) throw Object.assign(new Error(result.error),{code:result.code})
    return result.data
  }
}

// A dependency key describes exactly one visible result. Do not flash a previous item while switching.
export function useRequest(key,fetcher) {
  const [state,set]=R.useState(null)
  R.useEffect(()=>{
    if (!key) { set(null); return }
    const ctrl = new AbortController()
    const update=value=>{ if(!ctrl.signal.aborted) set({key,...value}) }
    Promise.resolve().then(()=>fetcher(ctrl.signal)).then(data=>update({data}),error=>update({error:error.message}))
    return ()=>ctrl.abort()
  },[key])
  return key && state?.key===key ? state : {}
}
