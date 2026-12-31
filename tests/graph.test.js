import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commitGraph,strokePaths } from '../plugins/workspace/graph.js'

const row=(hash,...parents)=>({hash,parents})
const ids=lanes=>lanes.map(item=>item?.hash || null)

function verify(rows) {
  const {nodes}=commitGraph(rows)
  const pending=new Set()
  for (let i=0;i<rows.length;i++) {
    const {hash,parents}=rows[i],node=nodes[i]
    if (i) assert.strictEqual(node.before,nodes[i-1].after)
    if (pending.has(hash)) assert.equal(node.before[node.lane].hash,hash)
    pending.delete(hash)
    parents.forEach(id=>pending.add(id))
    const actual=ids(node.after).filter(Boolean)
    assert.equal(new Set(actual).size,actual.length)
    assert.deepEqual(new Set(actual),pending)
    for (const edge of node.bends) {
      assert.ok(edge.to>=0 && edge.to<node.span && edge.from>=0 && edge.from<node.span)
      assert.ok(node.after[edge.to])
    }
    for (const d of strokePaths(node).values()) assert.doesNotMatch(d,/NaN|undefined/)
  }
  return nodes
}

test('lanes for merges, branches converging at a shared parent, and disjoint tips',()=>{
  const rows=[row('new','merge'),row('merge','main','right','other'),row('other','start'),row('right','base'),
    row('tip','side'),row('side','start'),row('main','base'),row('base','start'),row('start')]
  const nodes=verify(rows)
  assert.deepEqual(ids(nodes[1].after),['main','right','other'])
  assert.equal(nodes[1].bends.length,2)
  assert.deepEqual(ids(nodes[7].after),['start'])
  assert.equal(nodes[8].lane,0)
  assert.deepEqual(nodes.at(-1).after,[])
})

test('the first 200 rows have identical geometry before and after pagination',()=>{
  const rows=[row('head','0','other')]
  for(let i=0;i<220;i++) rows.push(row(String(i),String(i+1)))
  rows.push(row('other','220'),row('220'))
  const nodes=verify(rows)
  assert.deepEqual(commitGraph(rows.slice(0,200)).nodes,nodes.slice(0,200))
  assert.deepEqual(ids(nodes[199].after),['199','other'])
  assert.equal(nodes.at(-1).lane,0)
})

test('a filtered list never invents edges between matches',()=>{
  const {nodes,columns}=commitGraph([row('latest','p','q'),row('first','base')],true)
  assert.equal(columns,1)
  assert.ok(nodes.every(n=>strokePaths(n).size===0))
})
