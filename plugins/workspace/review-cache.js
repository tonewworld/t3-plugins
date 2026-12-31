// One memory budget across all panels. Only plain results are retained,
// never React elements, editor handles, rendered diff trees or credentials.
export function reviewCache({bytes=16*1024*1024,limit=96,idle=300000,now=Date.now}={}) {
  const entries=new Map()
  let size=0,timer
  function drop(key) {
    const old=entries.get(key)
    if (!old) return
    size-=old.cost
    entries.delete(key)
    if (!entries.size) {clearTimeout(timer);timer=null}
  }
  function expire() {
    timer=null
    for (const [key,item] of entries) {
      if (item.until>now()) break
      drop(key)
    }
    schedule()
  }
  function schedule() {
    if (timer || !entries.size) return
    const first=entries.values().next().value
    timer=setTimeout(expire,Math.max(1,first.until-now()))
    timer.unref?.()
  }
  function get(key) {
    const item=entries.get(key)
    if (!item) return
    if (item.until<=now()) {drop(key);return}
    entries.delete(key)
    item.until=now()+idle
    entries.set(key,item)
    return item.value
  }
  function put(key,value) {
    const data=value.data
    const count=data?.files?.length || value.rows?.length || value.git?.refs?.length || 0
    // Avoid serializing megabytes of source just to weigh a text pair.
    const cost=512+2*key.length+(typeof data?.left==='string' ?
      2*(data.left.length+data.right.length)+1024 : JSON.stringify(value).length*2+count*192)
    drop(key)
    if (cost>bytes) return
    while(entries.size && (size+cost>bytes || entries.size>=limit)) drop(entries.keys().next().value)
    entries.set(key,{value,cost,until:now()+idle})
    size+=cost
    schedule()
  }
  return {get,put,drop,get count(){return entries.size},get size(){return size}}
}

export const reviews=reviewCache()
const namespaces=new WeakMap()
let serial=0
export function cacheKey(c,...parts) {
  // The host already isolates sessions by environment, project and thread.
  // Keep only their numeric namespaces so eviction can release the session.
  if (!namespaces.has(c.session)) namespaces.set(c.session,++serial)
  return JSON.stringify([namespaces.get(c.session),...parts])
}
