import {R} from './ui.js'
import {reviews,cacheKey} from './review-cache.js'

const retryable=error=>!['SCOPE','AUTH'].includes(error.code)

// Commands and tools can advance T3's workspace marker without touching a file.
// Compare lightweight repository state first and keep the last verified view
// mounted while that check runs. Rapid hints share a bounded trailing check.
export function useRepository(c,repo,local,enabled,revision,mutation) {
  const key=cacheKey(c,'state',repo)
  const [state,set]=R.useState(()=>reviews.get(key))
  const check=R.useRef(null)
  const previous=R.useRef({revision,mutation,pending:!!c.props.selectedFilePending})
  R.useEffect(()=>{
    if (!enabled) return
    const ctrl=new AbortController()
    const win=c.native.ownerDocument.defaultView
    let last=state?.git ? state : reviews.get(key)
    let timer,running=false,queued=false,force=false,firstHint=0
    async function run() {
      clearTimeout(timer)
      if (running) { queued=true;return }
      const manual=force
      force=false
      firstHint=0
      running=true
      try {
        const result=await c.request('state',{repo,probe:true,local,known:last?.stamp},ctrl.signal)
        if (ctrl.signal.aborted) return
        const git=result.git || last?.git
        if (!git) throw new Error('仓库状态缺失，请重新加载')
        const next={
          git,stamp:result.stamp,checked:Date.now(),
          disk:local ? result.disk : last?.disk,
          manual:(last?.manual || 0)+(manual?1:0)
        }
        // Preserve object identity for branch lists, open menus and diff viewers.
        if (!last || last.error || last.git!==git || next.disk!==last.disk || manual) {
          reviews.put(key,next)
          set(next)
          last=next
        } else last.checked=next.checked
      } catch(error) {
        if (ctrl.signal.aborted) return
        reviews.drop(key)
        last={...(retryable(error)?last:null),error:error.message}
        set(last)
      } finally {
        running=false
        if (queued && !ctrl.signal.aborted) { queued=false; schedule(force) }
      }
    }
    function schedule(immediate=false) {
      clearTimeout(timer)
      if (immediate) {force=true;run();return}
      const now=Date.now()
      firstHint ||= now
      const earliest=(last?.checked || 0)+1200
      const due=Math.max(earliest,Math.min(firstHint+1600,now+280))
      timer=setTimeout(run,Math.max(0,Math.min(1600,due-now)))
    }
    check.current=schedule
    const onFocus=()=>schedule()
    win.addEventListener('focus',onFocus,{signal:ctrl.signal})
    if (!last?.git || last.error || (local && !last.disk)) run()
    else schedule()
    return ()=>{clearTimeout(timer);ctrl.abort();check.current=null}
  },[key,local,enabled])
  const pending=!!c.props.selectedFilePending
  R.useEffect(()=>{
    const old=previous.current
    previous.current={revision,mutation,pending}
    if (old.revision!==revision) check.current?.(true)
    else if (mutation!==old.mutation || (old.pending && !pending)) check.current?.()
  },[revision,mutation,pending])
  return state || {}
}

// A logical target and its freshness are independent. A *different* target
// must never show the old pair. The same target can keep its last result
// through validation. Slow scans finish even if a new hint arrives meanwhile.
export function useReviewRead(c,op,params,version) {
  const key=cacheKey(c,op,params)
  const [state,set]=R.useState(()=>({key,value:reviews.get(key)}))
  const current=state.key===key ? state.value : reviews.get(key)
  if (state.key!==key) set({key,value:current})
  const task=R.useRef(null)
  R.useEffect(()=>{
    const ctrl=new AbortController()
    let last=current
    let running=false,wanted
    task.current=async next=>{
      wanted=next
      if (running) return
      running=true
      try {
        while (!ctrl.signal.aborted && wanted!=null && (!last || last.error || last.version!==wanted)) {
          const requested=wanted
          try {
            const result=await c.request(op,{...params,known:last?.data?.stamp},ctrl.signal)
            if (ctrl.signal.aborted) return
            const data=result.unchanged ? last.data : result
            const value={data,version:requested}
            reviews.put(key,value)
            if (last?.data!==data || last?.error) set({key,value})
            last=value
          } catch(error) {
            if (ctrl.signal.aborted) return
            reviews.drop(key)
            last={data:retryable(error) && error.code!=='STALE' ? last?.data : undefined,error:error.message}
            set({key,value:last})
            if (requested===wanted) break
          }
        }
      } finally { running=false }
    }
    return ()=>{ ctrl.abort();task.current=null }
  },[key])
  // A revision can retry an error. A successfully read commit/parent pair
  // is immutable, even if the user refreshes a different working tree.
  R.useEffect(()=>{task.current?.(params.hash===null ? version : 0)},[key,version])
  return current || {}
}
