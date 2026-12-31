import {R,h,button,icon,bar,clip,leaf,short,space,select,glyph,note,label} from './ui.js'
import {useRepository,useReviewRead} from './review-reads.js'
import {cacheKey,reviews} from './review-cache.js'
import {Commits,FileRows,Resize} from './lists.js'
import {Diff,diffKey} from './diff.js'
import {BranchPicker,Operation,CommitMenu} from './operations.js'

function locationFor(s,repo) {
  if (!s.byRepo.has(repo)) s.byRepo.set(repo,{ref:'@',search:'',log:{},local:{},history:{},selected:null})
  return s.byRepo.get(repo)
}
function changeRepoView(c,mem,ref) {
  mem.ref=ref
  mem.log={height:mem.log.height}
  mem.history={height:mem.history.height}
  mem.selected=null
  mem.search=''
  c.show('history')
  c.notify()
}

export function GitView({c,mode,repo,revision,mutation}) {
  const s=c.session
  const mem=locationFor(s,repo)
  const [overlay,toggle]=R.useState(null)
  const [banner,tell]=R.useState(null)
  const refresh=()=>{c.hover.clear();c.refresh()}
  const tab=s.tabs.find(t=>t.id===s.active)
  const pinned=mode==='pinned' && tab
  const local=mode==='local' || pinned?.hash===null
  const state=useRepository(c,repo,local,!pinned || local,revision,mutation)
  const git=state.git
  const version=state.disk ? state.disk+'/'+state.manual : null
  c.pin=ctx=>{
    const tab={...ctx}
    if (tab.hash===null) delete tab.parent
    tab.id=diffKey(tab)
    const existing=s.tabs.find(t=>t.id===tab.id)
    if (!existing) s.tabs=[...s.tabs,tab]
    s.active=tab.id
    s.repo=tab.repo
    c.show('pinned')
    c.notify()
  }
  const invoke=(kind,params={})=>{if(git) toggle({kind,params,git})}
  const finish=(outcome)=>{
    toggle(null)
    if (!outcome) return
    if (['switch','drop','reset'].includes(outcome.done)) changeRepoView(c,mem,outcome.done==='switch'?'@':outcome.current)
    tell({repo,message:outcome.message||outcome.done+' 已完成',problem:!outcome.done})
    refresh()
  }
  const guard=c.guard()
  const disabled=!git || !!git.ongoing || !!state.error || !guard.write
  function tools(){
    const sync=(kind,title)=>button(title,()=>invoke(kind),{icon:kind,css:kind==='push'?'mt-primary':'',disabled:disabled || !git?.remotes.length,
      title:!guard.write?'会话没有版本控制写入权限':!git?.remotes.length?'尚未配置远端':title})
    const chooseRepo=next=>{s.repo=next;c.hover.clear();c.notify()}
    const picker=c.repos.length>1 ?
      select(repo,c.repos.map(p=>[p,leaf(p)]),chooseRepo,'选择仓库 · '+repo,{className:'mt-repo',disabled:c.writing}) :
      clip(leaf(repo),'mt-repo',repo)
    return bar(picker,button(clip(label(git?.branch) || short(git?.head) || '分支'),()=>invoke('branches'),{
      icon:'branch',css:'mt-branch',disabled:!git,title:'浏览分支或新建分支 · '+repo+'\n当前 '+(git?.branch || git?.head || '')}),
      icon('fetch','刷新当前仓库',refresh),space(),sync('fetch','Fetch'),sync('pull','Pull'),sync('push','Push'))
  }
  return h('div',{className:'mt-git',key:repo},
    state.error && git && h('div',{className:'mt-issue'},'当前显示上次结果 · '+state.error,button('重试',refresh)),
    pinned && (!local || git) ? h(Diff,{key:tab.id,c,context:tab,full:true,version,head:git?.head}) :
    h(R.Fragment,null,tools(),
      git?.ongoing && h('div',{className:'mt-issue'},'Git 操作尚未结束 · '+git.ongoing+'，请在外部工具中处理后刷新。'),
      banner?.repo===repo && h('div',{className:banner.problem?'mt-issue':'mt-info'},clip(banner.message,'mt-grow'),icon('close','关闭提示',()=>tell(null))),
      !git ? note(state.error || '读取当前分支…',state.error && button('重试',refresh)) :
        mode==='local' ? h(Changes,{c,git,mem:mem.local,commit:null,version}) :
          h(Log,{key:JSON.stringify([repo,mem.ref]),c,git,mem,invoke,disabled,revision}),
      overlay?.kind==='branches' && h(BranchPicker,{c,git:overlay.git,mem,invoke,onClose:()=>finish(),
        browse:ref=>{finish();changeRepoView(c,mem,ref)}}),
      overlay && overlay.kind!=='branches' && h(Operation,{key:overlay.kind,c,...overlay,onClose:finish})))
}

function useLog(c,git,mem,query,revision) {
  const ref=mem.ref
  const key=R.useMemo(()=>{
    const tip=name=>git.refs.find(r=>r.ref===name)?.hash
    const tips=ref==='*' ? [git.head,...git.refs.map(r=>r.hash)] :
      ref==='@' ? [git.head,tip(git.upstream)] : [tip(ref)]
    return cacheKey(c,'history',git.path,ref,query,[...new Set(tips.filter(Boolean))].sort())
  },[git,ref,query])
  const [state,update]=R.useState(()=>reviews.get(key))
  const current=state?.key===key ? state : reviews.get(key)
  if (current!==state) update(current)
  // Log is keyed by repository and branch scope. For an advancing tip only,
  // keep its previous page until the new page arrives. Never mix searches.
  const previous=R.useRef(null)
  R.useLayoutEffect(()=>{
    if (current?.rows && !current.error) previous.current={query,rows:current.rows}
    else if (current?.error || previous.current?.query!==query) previous.current=null
  },[query,current?.rows,current?.error])
  const active=R.useRef(null)
  function request(old) {
    if (active.current) return
    const ctrl=new AbortController()
    active.current=ctrl
    const append=old?.key===key && old.cursor
    update({...(append?old:{key}),loading:true})
    c.request('history',{repo:git.path,ref,query,cursor:append?old.cursor:null},ctrl.signal)
      .then(({rows,cursor})=>{
        if (ctrl.signal.aborted) return
        const result={rows:append?[...old.rows,...rows]:rows,cursor,key}
        reviews.put(key,result)
        update(result)
      }).catch(error=>{
        if (!ctrl.signal.aborted) update({...(append?old:{key}),error:error.message,loading:false})
      }).finally(()=>{if (active.current===ctrl) active.current=null})
  }
  R.useEffect(()=>()=>{active.current?.abort();active.current=null},[key])
  R.useEffect(()=>{
    if (!current?.rows || current.error) request(current)
  },[key,revision])
  if (!current?.rows && !current?.error && previous.current?.query===query)
    return {loading:true,rows:previous.current.rows}
  if (!current) return {loading:true}
  return {...current,more:current.cursor && !current.error ? ()=>request(current) : null}
}

function Log({c,git,mem,invoke,disabled,revision}) {
  const [menu,setMenu]=R.useState(null)
  const [term,set]=R.useState(mem.search)
  const [query,filter]=R.useState(mem.search)
  const info=useLog(c,git,mem,query,revision)
  const {rows,error,more,loading}=info
  const selected=rows?.find(r=>r.hash===mem.selected) || rows?.[0]
  R.useEffect(()=>{
    if (term===query) return
    const timer=setTimeout(()=>{ mem.search=term;mem.log.scroll=0;filter(term) },230)
    return ()=>clearTimeout(timer)
  },[term])
  const choose=row=>{mem.selected=row.hash;c.notify()}
  const context=(index,x,y)=>{
    const commit=rows[index]
    choose(commit)
    setMenu({commit,x,y,git})
  }
  const list=R.useMemo(()=>rows?.length && h(Commits,{rows,git,selected,choose,context,more,
    loading,error,filtered:!!query.trim(),memory:mem.log}),[rows,git,selected,loading,error,query,mem])
  const scope=mem.ref==='@' ? (git.upstreamAddsCommits ?
    (git.upstream.startsWith('refs/remotes/')?'含远端更新':'含跟踪分支更新'):null) :
    mem.ref===git.branch ? null : mem.ref==='*'?'全部分支':label(mem.ref)
  return h(R.Fragment,null,
    bar(scope && button(clip(scope),()=>invoke('branches'),{title:'浏览范围 · '+(mem.ref==='@'?label(git.branch)+' 和 '+label(git.upstream):scope),css:'mt-accent mt-scope'}),
      h('label',{className:'mt-search'},glyph('find'),h('input',{value:term,placeholder:'SHA、作者或提交说明','aria-label':'搜索提交',
        onChange:e=>set(e.target.value),onKeyDown:e=>{if(e.key==='Escape' && !e.nativeEvent.isComposing){e.stopPropagation();set('')}}}))),
    menu && menu.git===git && menu.commit===selected && h(CommitMenu,{...menu,disabled,invoke,dismiss:()=>setMenu(null)}),
    h(Resize,{memory:mem.log,initial:rows?.length?'min(27%, '+(rows.length*28+2)+'px)':'27%',name:'提交列表高度'},
      !rows?.length ? note(error || (loading?'正在读取提交…':'此范围没有匹配的提交'),error && button('刷新',c.refresh)) :
        list),
    selected && h(Changes,{key:selected.hash,c,git,mem:mem.history,commit:selected,version:revision}))
}

function Changes({c,git,mem,commit,version}) {
  const hash=commit?.hash || null
  const parent=hash ? (hash===mem.commit && commit.parents.includes(mem.parent)?mem.parent:commit.parents[0] || ''):git.head
  const repo=git.path
  const params={repo,hash,parent}
  const result=useReviewRead(c,'changes',params,version)
  const files=result.data?.files
  const file=R.useMemo(()=>files?.find(f=>(f.after || f.before)===mem.path) || files?.[0],[files,mem.path])
  const parentOptions=commit?.parents.map((id,i)=>[id,'父 '+(i+1)+' · '+short(id)])
  // Save just the most recent coordinates and paths per view. Never retain
  // the comparison or either document in a long-lived session.
  const diff=R.useMemo(()=>{
    if (!file) return
    const next={...params,before:file.before,after:file.after}
    return mem.last && diffKey(mem.last)===diffKey(next) ? mem.last : next
  },[file?.before,file?.after,hash,parent,repo,mem])
  R.useLayoutEffect(()=>{if (diff) mem.last=diff},[diff,mem])
  const choose=selected=>{mem.path=selected.after || selected.before;c.notify()}
  const pin=f=>c.pin({...params,...f})
  const list=R.useMemo(()=>{
    if (!files?.length) return
    const key=JSON.stringify([repo,hash,parent])
    const nested=files.some(f=>(f.after || f.before).includes('/'))
    const initial='min('+(hash?'17%':'30%')+', '+Math.max(32,files.length*38+(nested?32:0))+'px)'
    return h(Resize,{memory:mem,initial,name:'变更文件高度'},
      h(FileRows,{key,memory:mem,files,current:file,choose,pin}))
  },[repo,hash,parent,mem,files,file])
  const numbers=R.useMemo(()=>{
    if (!files) return
    let added=0,removed=0
    for (const f of files) {added+=f.added||0;removed+=f.removed||0}
    return [added,removed]
  },[files])
  return h(R.Fragment,null,
    bar(h('strong',null,hash?'变更文件':'本地变更'),files && h('span',{className:'mt-dim'},files.length),
      numbers && h('span',{className:'mt-green mt-mono'},'+'+numbers[0]),
      numbers && h('span',{className:'mt-red mt-mono'},'−'+numbers[1]),space(),
      parentOptions?.length>1 && select(parent,parentOptions,value=>{mem.commit=hash;mem.parent=value;c.notify()},'选择比较父提交',{className:'mt-parent'}),
      clip(hash?short(hash):'HEAD ↔ 工作区','mt-mono mt-dim',hash || (git.head || '空树'))),
    result.error && !!files?.length && h('div',{className:'mt-issue'},'上次变更列表 · '+result.error,button('重试',c.refresh)),
    !files?.length ? note(result.error || (files ? (hash?'此比较没有文件变更':'工作区干净') : '正在读取变更路径…'),
      result.error && button('刷新',c.refresh)) : h(R.Fragment,null,
      list,
      h(Diff,{key:diffKey(diff),c,context:diff,version})))
}
