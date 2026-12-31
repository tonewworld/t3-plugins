// Positions in T3 are zero-based UTF-16 columns. Do not split an entire
// document into strings for one reveal, preview or selection change.
export function offsetOf(source,row,col=0) {
  if (typeof source!=='string' || !Number.isInteger(row) || row<0) return null
  let start=0
  for (let i=0;i<row;i++) {
    const next=source.indexOf('\n',start)
    if (next<0) return null
    start=next+1
  }
  return start+col
}

export function lineWindow(source,first,last) {
  let start=offsetOf(source,first)
  if (start===null) return []
  const rows=[]
  for (let i=first;i<=last;i++) {
    const end=source.indexOf('\n',start)
    if (end<0) {rows.push(source.slice(start));break}
    rows.push(source.slice(start,source[end-1]==='\r'?end-1:end))
    start=end+1
  }
  return rows
}
