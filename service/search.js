import { setImmediate as yieldToIO } from 'node:timers/promises'
import { StringDecoder } from 'node:string_decoder'
import { check, run, safePath, fileText } from './common.js'

const binary='!*.{png,webp,jpg,jpeg,gif,pvr,psd,tga,ttf,woff,woff2,otf,mp3,wav,ogg,mp4,so,dll,pk2mz,skel,pvr,astc,ktx,ktx2,dds,fbx,ogg,m4a,zip,jar,7z,gz,apk,pdf,ico}'
const ext='lua,cs,ts,tsx,js,jsx,cjs,mjs,vue,java,kt,py,go,rb,rs,swift,c,h,hpp,cc,cpp,m,mm,sh,shader,sql,css,scss,html,xml'
const code=new RegExp('\\.(?:'+ext.replaceAll(',','|')+')$','i')
const type='workspacesource:*.{'+ext+'}'
const common=['--no-config','--threads','12','--no-messages','--color','never']
const validPath=name=>name && !/[\0\r\n\ufffd]/.test(name) && !/(?:^|\/)\.git(?:\/|$)/i.test(name)
const relative=name=>name.startsWith('./') ? name.slice(2) : name
const order=(a,b)=>b.score-a.score || a.file.length-b.file.length || a.file.localeCompare(b.file)
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')

// Share one on-demand list between successive keystrokes. Keep UTF-8 pages,
// not hundreds of thousands of objects. A new workspace or a refresh evicts it.
const pools=new WeakMap()
export function invalidateSearch(config) {
  const pool=pools.get(config)
  if (pool) { clearTimeout(pool.timer);pool.abort.abort();pools.delete(config) }
}
function inventory(config,entry,refresh) {
  let pool=pools.get(config)
  if (pool && pool.entry===entry && !refresh && Date.now()<pool.expires) return pool
  invalidateSearch(config)
  pool={entry,abort:new AbortController(),pages:[],expires:Date.now()+25000}
  pools.set(config,pool)
  pool.timer=setTimeout(()=>{ if (pools.get(config)===pool) invalidateSearch(config) },25000)
  pool.timer.unref()
  let tail=Buffer.alloc(0),bytes=0
  pool.ready=run(config.rg,[...common,'--files','--null','--','.'],{
    cwd:entry.root,signal:pool.abort.signal,timeout:15000,max:160_000_000,allow:[1,2],
    onChunk(chunk) {
      const data=tail.length?Buffer.concat([tail,chunk]):chunk
      const end=data.lastIndexOf(0)+1
      if (end) pool.pages.push(data.subarray(0,end))
      tail=data.subarray(end)
      bytes+=chunk.length
    }
  }).then(result=>{
    pool.partial=result.code===2
    if (bytes>32*1024*1024 && pools.get(config)===pool) pools.delete(config)
  },error=>{
    if (pools.get(config)===pool) pools.delete(config)
    throw error
  })
  return pool
}

async function fileSearch(config,entry,body,signal,limit) {
  const {filter='all',refresh=false,recent=[]}=body
  check(Array.isArray(recent) && recent.length<=100 && recent.every(f=>typeof f==='string' && f.length<=4096),'最近文件列表无效')
  const needle=body.query.trim().toLowerCase().replaceAll('\\','/')
  if (!needle && !recent.length) {
    if (refresh) invalidateSearch(config)
    return {matches:[],limited:false,partial:false}
  }
  const pool=inventory(config,entry,refresh)
  await pool.ready
  signal.throwIfAborted()
  const preferred=new Map(recent.map((file,i)=>[file,100-i]))
  const terms=needle.split(/\s+/).filter(Boolean)
  const withPath=needle.includes('/')
  const probe=new RegExp(escape(terms[0] || ''),'ig')
  const best=[]
  let count=0,cutoff,pages=0
  for (const page of pool.pages) {
    if ((++pages&15)===0) {
      await yieldToIO()
      signal.throwIfAborted()
    }
    const text=page.toString('utf8')
    probe.lastIndex=0
    while(probe.exec(text)) {
      const index=probe.lastIndex-(terms[0]?.length || 0)
      const end=text.indexOf('\0',index)
      if(end<0) break
      const file=relative(text.slice(text.lastIndexOf('\0',index-1)+1,end))
      probe.lastIndex=end+1
      const freq=preferred.get(file) || 0
      if (!needle && !freq) continue
      const base=file.slice(file.lastIndexOf('/')+1).toLowerCase()
      const isLua=base.endsWith('.lua')
      const isCode=isLua || code.test(base)
      if ((filter==='code' && !isCode) || (filter==='lua' && !isLua)) continue
      const lower=withPath || terms.length>1 ? file.toLowerCase() : base
      if (terms.length>1 && !terms.every(term=>lower.includes(term))) continue
      const name=withPath ? lower : base
      const quality=!needle ? 0 : name===needle ? 5 :
        name.startsWith(needle) ? (!withPath && name.lastIndexOf('.')===needle.length ? 5 : 4) :
        name.includes(needle) ? 3 : terms.length>1 && terms.some(term=>base.includes(term)) ? 2 : 0
      // A full name with extension wins. For "panel", prefer PanelView.lua
      // to panel.png and file-name hits to matches only in a parent directory.
      const score=(name===needle?24000:0)+(isCode?8000:0)+(quality>0?4000:0)+quality*1000+freq*28+(isLua?90:0)
      if (cutoff && (score<cutoff.score || score===cutoff.score && file.length>cutoff.file.length)) continue
      if (!validPath(file)) continue
      best.push({file:safePath(file),score})
      count++
      if (best.length>=limit*2) {
        best.sort(order)
        best.length=limit
        cutoff=best[limit-1]
      }
    }
  }
  return {matches:best.sort(order).slice(0,limit).map(({file})=>({file})),limited:count>limit,partial:pool.partial}
}

export async function searchProject(config,entry,body,signal,progress) {
  const {query,kind,filter='all',limit=160}=body
  signal.throwIfAborted()
  check(kind==='text' || kind==='file','请选择文件名或文本搜索')
  check(['all','code','lua'].includes(filter),'未知的文件类型')
  check(Number.isInteger(limit) && limit>0 && limit<=1600,'结果数量无效')
  check(typeof query==='string' && (kind==='file'||query.trim()) && query.length<=240 && !/[\0\r\n]/.test(query),'请输入单行搜索内容（最多 240 个字符）')
  if (kind==='file') return fileSearch(config,entry,body,signal,limit)

  const matches=[]
  let limited=false,partial=false,last=0,sent=0
  const emit=()=>{
    if (!progress || matches.length===sent) return
    progress(matches.slice(sent))
    sent=matches.length
    last=performance.now()
  }
  function add(record) {
    if (!record) return
    const {type,data}=JSON.parse(record)
    if (type!=='match' || !data.path.text || data.lines.text==null || !data.submatches.length) return
    const file=relative(data.path.text)
    if (!validPath(file)) return
    if (matches.length>=limit) {limited=true;return false}
    // rg reports UTF-8 bytes. T3, Lua Pinpoint and browser ranges use UTF-16.
    const content=data.lines.text
    const index=Buffer.from(content).subarray(0,data.submatches[0].start).toString('utf8').length
    const excerpt=content.slice(Math.max(0,index-64),index+query.length+100).trim()
    matches.push({file:safePath(file),line:data.line_number,col:index+1,excerpt})
    if (!sent || matches.length-sent>=48 || performance.now()-last>55) emit()
  }
  // Publish the first code hit immediately. An exhaustive scan of other text
  // formats can keep going while the user reads, previews or opens that hit.
  const phases=filter==='lua' ? [['--type','lua']] :
    [['--type-add',type,'--type','workspacesource'],...(filter==='all'?[['--type-add',type,'--type-not','workspacesource']]:[])]
  for (const phase of phases) {
    let tail=''
    const decoder=new StringDecoder('utf8')
    const result=await run(config.rg,[...common,'--no-mmap','--json','--line-buffered','--fixed-strings','--ignore-case',
      '--max-filesize','2M','--iglob',binary,...phase,'--',query,'.'],{
      cwd:entry.root,signal,timeout:18000,max:160_000_000,allow:[1,2],
      onChunk:chunk=>{
        const records=(tail+decoder.write(chunk)).split('\n')
        tail=records.pop()
        for (const record of records) if (add(record)===false) return false
      }})
    partial ||= result.code===2
    if (!limited) add(tail+decoder.end())
    emit()
    if (limited) break
  }
  return {matches,limited,partial}
}

export async function snippet(entry,{file,line=1}) {
  check(Number.isSafeInteger(line) && line>0,'无效的预览行号')
  const content=await fileText(entry.root,file,2*1024*1024)
  check(typeof content.text==='string',content.reason || '此文件暂不支持预览')
  const first=Math.max(0,line-1-70)
  const lines=[],text=content.text
  // The preview needs at most 151 lines, even when a match is near EOF.
  let start=0
  for (let i=0;i<line+80;i++) {
    const next=text.indexOf('\n',start)
    if (i>=first) {
      const end=next===-1 ? text.length : text[next-1]==='\r' ? next-1 : next
      lines.push(text.slice(start,Math.min(end,start+4000)))
    }
    if (next===-1) break
    start=next+1
  }
  return {first,lines}
}
