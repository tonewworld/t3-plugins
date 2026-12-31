import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import path from 'node:path'

function processes() {
  const rows = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,comm='], {encoding:'utf8'})
  return rows.trim().split('\n').map(line => {
    const [,pid,parent,cmd] = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)
    return {pid:+pid, parent:+parent, cmd}
  })
}

// Only include descendants of the fresh application. The driver, its parent,
// the sampler and existing windows of the same application are excluded.
export function codeRoot() {
  const list = processes()
  let row = list.find(p => p.pid === process.pid)
  while (row && !row.cmd.endsWith('/Contents/MacOS/Code')) {
    row = list.find(p => p.pid === row.parent)
  }
  assert.ok(row, 'Could not identify the test window')
  return row.pid
}

export async function sample(dir, roots, includeServer = false) {
  const readings = []
  for (let i = 0; i < 7; ++i) {
    if (i) await delay(500)
    const list = processes()
    const selected = new Set(roots)
    for (const pid of selected) {
      for (const p of list) {
        if (p.parent === pid && p.cmd !== '/bin/ps') selected.add(p.pid)
      }
    }
    const output = execFileSync(path.join(dir,'meter'), [...selected].map(String), {encoding:'utf8'})
    const bytes = new Map(output.trim().split('\n').map(row => row.split(' ').map(Number)))
    assert.ok(roots.every(pid => bytes.get(pid) > 0), 'A measured process exited')
    const reading = {total:[...bytes.values()].reduce((a,b) => a+b,0), processes:bytes.size}
    if (includeServer) {
      const servers = list.filter(p => selected.has(p.pid) && path.basename(p.cmd)==='emmylua_ls')
      assert.equal(servers.length,1,'Expected a single EmmyLua server')
      reading.server = bytes.get(servers[0].pid)
      assert.ok(reading.server > 0)
    }
    if (roots.length === 2) reading.service = bytes.get(roots[1])
    readings.push(reading)
  }
  return readings
}
