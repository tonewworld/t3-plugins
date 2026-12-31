// Optional repeatable workload for the same disposable repository and packaged
// renderer on two builds. Do not connect to a user's desktop or git remote.
import assert from 'node:assert/strict'

export async function profile({page,traffic,file,record,button}) {
  const host=page.locator('#test-host')
  const prefix=Array.from({length:3600},(_,i)=>'local perf_match_'+i+' = '+i+'\n').join('')
  const sample=n=>prefix+Array.from({length:31},(_,i)=>'local tail_'+i+' = '+(i+n)+'\n').join('')
  file('demo.lua',sample(0))
  record('initial long document')
  file('demo.lua',sample(7))
  record('change last block')
  file('demo.lua',sample(19))
  const diff=host.locator('.mt-diff [data-additions] [data-line]').first()
  const requests=()=>traffic.splice(0).reduce((out,p)=>{out[p]=(out[p]||0)+1;return out},{})
  const session=await page.context().newCDPSession(page)
  async function memory() {
    await session.send('HeapProfiler.collectGarbage')
    const {usedSize}=await session.send('Runtime.getHeapUsage')
    return {
      jsHeapMiB:+(usedSize/1048576).toFixed(2),
      ...await host.evaluate(el=>({elements:el.querySelectorAll('*').length,results:el.querySelectorAll('.mt-find-results *').length}))
    }
  }
  async function watch() {
    await host.evaluate(host=>{
      const viewer=host.querySelector('.mt-diff-scroll')
      const log={resets:0,paths:0,empty:0}
      const observer=new MutationObserver(records=>{
        for(const change of records) {
          for(const n of change.removedNodes) if(n===viewer || n.querySelector?.('.mt-diff-scroll')) log.resets++
          for(const n of change.addedNodes) if(n.textContent.includes('正在读取变更路径')) log.paths++
        }
        if(!host.querySelector('.mt-diff-scroll')) log.empty++
      })
      observer.observe(host,{childList:true,subtree:true})
      window.endSample=()=>{
        observer.disconnect()
        return {...log,retained:viewer===host.querySelector('.mt-diff-scroll')}
      }
    })
  }
  const state=async()=>page.evaluate(()=>window.endSample())
  const report=(test,values)=>console.log('PROFILE '+JSON.stringify({test,...values}))
  for (const title of ['本地变更','提交历史']) {
    await button(title).click()
    await diff.waitFor()
    report(title+' cold',{requests:requests(),...await memory()})
    await watch()
    for (let i=0;i<3;i++) {
      await page.evaluate(id=>{
        window.testHost.props.workspaceMutationId=JSON.stringify([id,null])
        window.testHost.show()
      },title+i)
      await page.waitForTimeout(600)
    }
    await page.waitForTimeout(1400)
    await diff.waitFor()
    report(title+' 3 notifications',{...await state(),requests:requests(),...await memory()})
    await button('代码').click()
    await button(title).click()
    await diff.waitFor()
    await page.waitForTimeout(1400)
    report(title+' reopen',{requests:requests(),...await memory()})
    await button('代码').click()
  }
  await page.keyboard.press('Meta+Shift+f')
  await page.getByLabel('搜索文件内容',{exact:true}).fill('perf_match_')
  for (const n of [160,480,800,1120,1440,1600]) {
    await host.locator('.mt-finder .mt-bar:last-child').filter({hasText:'前 '+n+' 处匹配'}).waitFor()
    if (n<1600) await button('显示更多匹配').click()
  }
  await host.locator('.mt-peek-code .mt-match').waitFor()
  const stats=await memory()
  report('1600 search hits',stats)
  if (await host.locator('.mt-find-hit[aria-setsize]').count()) {
    assert.ok(stats.results<500)
    const selected=host.locator('.mt-find-hit[aria-selected=true]')
    for (const [key,position] of [['ArrowUp',1600],['ArrowDown',1]]) {
      await page.keyboard.press(key)
      await host.locator('.mt-find-hit[aria-selected=true][aria-posinset="'+position+'"]').waitFor()
      assert.ok(await selected.evaluate(el=>{
        const view=el.closest('.mt-find-results').getBoundingClientRect()
        const box=el.getBoundingClientRect()
        return box.top>=view.top && box.bottom<=view.bottom
      }))
    }
  }
  await page.getByLabel('搜索文件内容',{exact:true}).focus()
  await page.keyboard.press('Escape')
  await host.locator('.mt-finder').waitFor({state:'hidden'})
  report('closed',await memory())
}
