import fs from 'node:fs'
import assert from 'node:assert/strict'

const {results,meta}=JSON.parse(fs.readFileSync(process.argv[2],'utf8'))
function median(values) {
  assert.ok(values.length>0 && values.every(Number.isFinite))
  const sorted=values.slice().sort((a,b)=>a-b)
  const m=Math.floor(sorted.length/2)
  return (sorted[m]+sorted[sorted.length-m-1])/2
}
const mib=(samples,key='total')=>median(samples.map(s=>s[key]))/1048576

const rows=results.map(({code,fork,workspace})=>{
  const editor=mib(code.footprint)
  const server=mib(code.footprint,'server')
  const git=mib(fork)
  const before=mib(workspace.before)
  const after=mib(workspace.after)
  const service=mib(workspace.after,'service')
  const external=editor+git
  const sidebar=after-before
  return {editor,server,git,external,before,after,service,sidebar,saved:external-sidebar}
})

// The headline compares the two median costs. The median of per-run savings may differ.
const totals=Object.fromEntries(Object.keys(rows[0]).map(k=>[k,median(rows.map(r=>r[k]))]))
const saved=totals.external-totals.sidebar
const times={}
for (const key of ['code','workspace']) {
  for (const action of ['definition','references','files','text']) {
    const calls=results.map(row=>row[key][action])
    if (!calls[0]) continue
    const first=calls.map(a=>a[0])
    const repeat=calls.flatMap(a=>a.slice(1))
    times[key+'.'+action]={first:median(first),minFirst:Math.min(...first),maxFirst:Math.max(...first),
      repeat:median(repeat),samples:repeat.length}
  }
}
console.log(JSON.stringify({meta,fixture:results[0].fixture,versions:{code:results[0].code.version,
  emmy:results[0].code.emmy,electron:results[0].workspace.electron},
  rounds:rows,medians:totals,savedMiB:saved,percent:saved/totals.external*100,times},
  (_,v)=>typeof v==='number'?Number(v.toFixed(3)):v,2))
