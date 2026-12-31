import { R,h,bar,space,button,select,field,Modal,note,useRequest } from './ui.js'
import { cursorInput } from './reader.js'

const providers=[['magpie','Magpie'],['codex','Codex CLI'],['compatible','OpenAI 兼容接口'],['deepseek','DeepSeek']]
const models={magpie:'magpieModel',codex:'model',compatible:'externalModel'}
const ruleExample='[{"name":"视图事件","mode":"references","symbols":["openPanel"],"prompt":"事件表中的名字也可能是调用。"}]'
const input=(value,change,opts={})=>h('input',{className:'mt-field-input',value,onChange:e=>change(e.target.value),...opts})
const toggle=(label,value,change)=>h('label',{className:'mt-check'},
  h('input',{type:'checkbox',checked:value,onChange:e=>change(e.target.checked)}),label)

export function Preferences({c,onClose}) {
  const result=useRequest('settings',signal=>c.request('lua/settings',{},signal))
  return h(Modal,{title:'Lua Pinpoint · 项目设置',onClose},
    result.data ? h(Form,{c,onClose,initial:result.data}) : note(result.error || '正在读取项目设置…'))
}
function Form({c,onClose,initial}) {
  const [settings,change]=R.useState(initial.settings)
  const [rules,setRules]=R.useState(()=>JSON.stringify(settings.projectSemantics,null,2))
  const [cache,setCache]=R.useState(initial.cache)
  const [busy,setBusy]=R.useState('')
  const [list,setList]=R.useState([])
  const [error,warn]=R.useState('')
  const [preview,display]=R.useState(null)
  const {provider}=settings
  const modelKey=models[provider]
  const pending=R.useRef(null)
  R.useEffect(()=>()=>pending.current?.abort(),[])
  const update=(key,value)=>{
    if (key==='provider') setList([])
    change(prev=>({...prev,[key]:value}))
    warn('')
    display(null)
  }
  const run=async action=>{
    const controller=new AbortController()
    pending.current=controller
    setBusy(action)
    warn('')
    display(null)
    try {
      if (action==='clear') {
        const info=await c.request('lua/clear',{},controller.signal)
        c.hover.clear()
        setCache(info.cache)
        return
      }
      if (action==='models') {
        setList(await c.request('lua/models',{settings},controller.signal))
        return
      }
      let projectSemantics
      try { projectSemantics=JSON.parse(rules) } catch { throw new Error('项目语义需要有效的 JSON 数组') }
      const next={...settings,projectSemantics}
      if (action==='preview') {
        const at=cursorInput(c)
        if (!at) throw new Error('请先在工作区源码中单击 Lua 符号，再打开设置预览')
        display(await c.request('lua/preview',{settings:next,...at},controller.signal))
        return
      }
      await c.request('lua/save',{settings:next},controller.signal)
      c.hover.clear()
      c.toast('已保存当前项目的 Lua Pinpoint 设置')
      onClose()
    } catch(error){ if (!controller.signal.aborted) warn(error.message) }
    finally { if (!controller.signal.aborted) setBusy('') }
  }
  return h(R.Fragment,null,
    h('fieldset',{className:'mt-form',disabled:!!busy},
      h('small',{className:'mt-wrap'},'工作区 '+c.root),
      h('div',{className:'mt-grid'},
        field('模型服务',select(provider,providers.map(([v,k])=>[v,k,v==='compatible'?!initial.endpoints.compatible:v==='codex'?!initial.endpoints.codex:false]),
          v=>update('provider',v),'模型服务')),
        field('推理强度',select(settings.effort,['low','medium','high','xhigh'].map(i=>[i,i]),
          v=>update('effort',v),'推理强度',{disabled:!(provider==='codex'||provider==='magpie'&&settings.magpieModel.startsWith('codex/gpt-'))}))),
      modelKey && field('模型 ID',bar(input(settings[modelKey],v=>update(modelKey,v),{list:'mt-models',placeholder:'填写模型 ID'}),
        provider!=='codex'&&button('读取列表',()=>run('models')),
        h('datalist',{id:'mt-models'},list.map(id=>h('option',{key:id,value:id})))),initial.endpoints[provider] || ''),
      list.length>0 && select(settings[modelKey],[['','选择模型'],...list.map(id=>[id,id])],v=>update(modelKey,v),'可用模型'),
      h('small',null,'仅在主动查询且需要判断候选时，向所选服务发送必要的代码片段与命中规则。密钥和接口地址由本机安装工具管理。'),
      h('div',{className:'mt-grid'},
        field('选择定义的置信门槛 (%)',input(settings.confidenceThreshold,v=>update('confidenceThreshold',+v),{type:'number',min:0,max:100})),
        field('查询超时 (秒)',input(settings.timeoutMs/1000,v=>update('timeoutMs',+v*1000),{type:'number',min:2,max:120}))),
      h('hr'),toggle('按需注入项目语义',settings.projectSemanticsEnabled,v=>update('projectSemanticsEnabled',v)),
      field('规则 · JSON 数组',h('textarea',{value:rules,rows:7,className:'mt-field-input',spellCheck:false,
        onChange:e=>{setRules(e.target.value); display(null);warn('')}}),
        '最多 32 条，每次命中最多 2 条。填写 prompt 和 file、symbols、line、receiver、context、candidates 中的至少一项。'),
      h('details',null,h('summary',null,'查看示例和检索范围'),h('pre',{className:'mt-wrap'},ruleExample),
        h('small',{className:'mt-wrap'},initial.roots.join('\n'))),
      button('预览当前符号 · 不调用模型',()=>run('preview'),{css:'mt-accent'}),
      preview && h('div',{className:'mt-info'},preview.direct?'本地已确定，无需提示词。':
        preview.matches.length ? preview.matches.map(item=>h('p',{key:item.index},(item.name || '#'+item.index)+' · '+item.prompt)) :
        '未命中规则 · '+preview.total+' 个候选'),
      h('hr'),toggle('缓存定位结果',settings.cache,v=>update('cache',v)),
      field('未使用后过期 (天)',input(settings.cacheDays,v=>update('cacheDays',+v),{type:'number',min:1,max:180})),
      bar(h('small',{className:'mt-grow'},'内存 '+cache.memory+'/'+cache.memoryLimit+' · 磁盘 '+cache.entries+'/'+cache.limit+' · '+
        (cache.bytes/1024).toFixed(1)+' KiB'),button('清空缓存',()=>run('clear'))),
      !settings.cache&&h('small',null,'保存时将清空当前工作区的导航缓存。'),
      initial.failed&&h('small',{className:'mt-red'},'磁盘缓存读写异常，请检查权限。')),
    error && h('div',{className:'mt-issue',role:'alert'},error),
    bar(busy && '处理中…',space(),button('取消',onClose),button('保存设置',()=>run('save'),{disabled:!!busy,css:'mt-primary'})))
}
