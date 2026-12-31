// A lane holds exactly one pending parent. Only earlier rows affect placement,
// so page boundaries, virtual scrolling and window resizes do not change edges.
export const rowHeight=28
const free=lanes=>{
  const i=lanes.indexOf(null)
  return i<0 ? lanes.length : i
}

export function commitGraph(rows,filtered=false) {
  let lanes=[]
  let columns=1
  const nodes=rows.map(row=>{
    const before=lanes
    const incoming=before.findIndex(x=>x?.hash===row.hash)
    const lane=incoming<0 ? free(before) : incoming
    const bends=[]
    lanes=before.slice()
    lanes[lane]=null
    // A text filter hides intermediate ancestors. Do not imply relationships
    // between the neighbouring hits or extend lanes to missing parents.
    if (!filtered) row.parents.forEach((hash,i)=>{
      const existing=lanes.findIndex(item=>item?.hash===hash)
      if (existing<0) {
        const target=i ? free(lanes) : lane
        lanes[target]={hash}
        if (target!==lane) bends.push({from:lane,to:target,color:target})
      } else if (!i && existing>lane) {
        // An earlier side branch already points to the first parent. Join
        // that branch back into the main line, preserving the trunk color.
        lanes[lane]=lanes[existing]
        lanes[existing]=null
        bends.push({from:existing,to:lane,color:existing})
      } else {
        bends.push({from:lane,to:existing,color:i?existing:lane})
      }
    })
    while (lanes.length && !lanes.at(-1)) lanes.pop()
    const span=Math.max(lane+1,before.length,lanes.length)
    columns=Math.max(span,columns)
    return {lane,span,before,after:lanes,bends}
  })
  return {nodes,columns}
}

// Draw only rows mounted by the virtual list. The edges end at exactly the
// next row's starting pixel. Coalesce paths by color for wide repositories.
export const palette=['#e6830d','#df4664','#267ce5','#17a17a','#9060d8','#009bb5','#cf6bc8','#81a328']
export const laneX=lane=>7.5+lane*15
export const graphWidth=count=>count*15
export function strokePaths(node) {
  const {lane,before,after,bends}=node
  const paths=new Map()
  const mid=rowHeight/2
  const add=(color,path)=>{
    const key=palette[color%palette.length]
    paths.set(key,(paths.get(key) || '')+path)
  }
  before.forEach((x,i)=>{
    if (x) add(i,'M'+laneX(i)+' 0V'+(after[i]===x?rowHeight:mid))
  })
  if (after[lane]) add(lane,'M'+laneX(lane)+' '+mid+'V'+rowHeight)
  for (const {from,to,color} of bends) {
    const a=laneX(from),b=laneX(to)
    add(color,`M${a} ${mid}C${a} ${mid+10} ${b} ${rowHeight-10} ${b} ${rowHeight}`)
  }
  return paths
}
