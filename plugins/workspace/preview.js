import {R,h,clip,leaf} from './ui.js'

// Small read-only excerpts stay cheap while the keyboard selection is moving.
// All source text goes through React text nodes, including matches and comments.
const keywords=new Set(('and break do else elseif end false for function goto if in local nil not or repeat return then true until while '+
  'async await class const continue default export extends from import new let static this throw try catch var void public private protected using namespace null').split(' '))
const tokens=/--.*|\/\/.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|0x[\da-fA-F]+|\b\d+(?:\.\d+)?\b|[a-zA-Z_]\w*/g
function painted(source,at,width) {
  const out=[]
  const emit=(start,end,kind)=>{
    if (end<=start) return
    let text=source.slice(start,end)
    if (at>=0 && start<at+width && end>at) {
      const a=Math.max(0,at-start), b=Math.min(text.length,at+width-start)
      text=h(R.Fragment,null,text.slice(0,a),h('mark',null,text.slice(a,b)),text.slice(b))
    }
    out.push(h('span',{className:kind?'mt-syn-'+kind:undefined,key:start},text))
  }
  let cursor=0
  for (const hit of source.matchAll(tokens)) {
    // A single minified line can otherwise produce thousands of spans.
    // Keep its remaining text selectable and retain the exact search hit.
    if (out.length>=128) break
    const word=hit[0],i=hit.index,end=i+word.length
    const kind=word.startsWith('--') || word.startsWith('//') ? 'comment' :
      /^["']/.test(word) ? 'string' : /^\d/.test(word) ? 'number' : keywords.has(word) ? 'keyword' :
        /^\s*\(/.test(source.slice(end,end+12)) || /\bfunction\s*$/.test(source.slice(Math.max(0,i-16),i)) ? 'call' : 'name'
    emit(cursor,i)
    emit(i,end,kind)
    cursor=end
  }
  emit(cursor,source.length)
  return out
}

export function emphasis(text,needle,column) {
  if (!needle) return text
  const i=column ?? text.toLowerCase().indexOf(needle.toLowerCase())
  if (i<0 || i>=text.length) return text
  return h(R.Fragment,null,text.slice(0,i),h('mark',null,text.slice(i,i+needle.length)),text.slice(i+needle.length))
}

export function CodeSlice({file,lines,first=0,row,col,width=0,message,caption=false}) {
  const viewport=R.useRef(null)
  R.useLayoutEffect(()=>{
    const node=viewport.current
    const line=node.querySelector('.mt-match')
    if (!line) return
    const mark=line.querySelector('mark')
    node.scrollTop=line.offsetTop-(node.clientHeight-line.offsetHeight)/2
    node.scrollLeft=mark && mark.offsetLeft+mark.offsetWidth>node.clientWidth-12 ?
      Math.max(0,mark.offsetLeft-node.clientWidth*.4) : 0
  },[file,lines,row,col])
  const rows=R.useMemo(()=>lines?.map((text,i)=>{
    const active=first+i===row
    return h('div',{key:first+i,className:active?'mt-match':undefined},
      h('span',{className:'mt-ln'},first+i+1),painted(text,active ? col:-1,width))
  }),[lines,first,row,col,width])
  return h('div',{className:'mt-excerpt'},
    caption && file && h('div',{className:'mt-excerpt-title'},clip(leaf(file),'mt-grow',file),h('span',{className:'mt-dim'},'L'+(row+1))),
    h('div',{className:'mt-peek-code',ref:viewport,tabIndex:0,'aria-label':'源码预览'},
      rows || h('p',{className:'mt-dim'},message || '正在预览…')))
}
