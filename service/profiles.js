import path from 'node:path'
import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises'
import http from './pinpoint/http-model.js'
import semantics from './pinpoint/semantics.js'
import { check, Notice, digest, nonce } from './common.js'

export const defaults = Object.freeze({
  provider:'magpie', magpieModel:'deepseek-flash', model:'gpt-6-luna', effort:'medium', externalModel:'',
  cache:true, cacheDays:30, confidenceThreshold:85, timeoutMs:25000,
  projectSemanticsEnabled:true, projectSemantics:[]
})
const id = /^[a-zA-Z0-9][a-zA-Z0-9_\-.:/]{0,179}$/
export function sanitize(raw = {}) {
  const settings = { ...defaults }
  for (const key of Object.keys(defaults)) if (Object.hasOwn(raw,key)) settings[key] = raw[key]
  check(['magpie','codex','deepseek','compatible'].includes(settings.provider),'未知模型服务')
  for (const key of ['magpieModel','model','externalModel']) {
    if (key === 'externalModel' && settings.provider !== 'compatible' && settings[key] === '') continue
    check(typeof settings[key] === 'string' && id.test(settings[key]),'模型 ID 无效')
  }
  check(['minimal','low','medium','high','xhigh'].includes(settings.effort),'请选择推理强度')
  for (const [key,min,max] of [['timeoutMs',2000,120000],['cacheDays',1,180],['confidenceThreshold',0,100]]) {
    check(Number.isInteger(settings[key]) && settings[key]>=min && settings[key]<=max,key+' 超出设置范围')
  }
  check(typeof settings.cache==='boolean' && typeof settings.projectSemanticsEnabled==='boolean','缓存或语义开关无效')
  const rules = settings.projectSemantics
  check(JSON.stringify(rules).length <= 64000,'规则过长')
  const { invalid } = semantics.compileRules(rules,'definition')
  check(!invalid.length,'请检查项目语义规则 '+invalid.join('、')+'，每条至少要有一个匹配条件和 prompt')
  return settings
}

export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file,'utf8')) }
  catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback
    throw new Notice('无法读取本机配置，请检查文件和权限')
  }
}
export async function saveJson(file, data) {
  await mkdir(path.dirname(file),{recursive:true,mode:0o700})
  const tmp = file + '.' + nonce()
  try {
    await writeFile(tmp,JSON.stringify(data,null,2),{flag:'wx',mode:0o600})
    await rename(tmp,file)
  } finally { await rm(tmp,{force:true}) }
}
export const storeDir = (config,entry) => path.join(config.dataDir,digest([config.environmentId,entry.root]))
export function options(config, state) {
  // Endpoints are installation settings. A workspace file or HTTP client cannot change them.
  const installed = { ...state, magpieBaseUrl:config.magpieBaseUrl || 'http://127.0.0.1:3425/v1',
    externalBaseUrl:config.externalBaseUrl || '' }
  check(state.provider !== 'codex' || config.codex,'尚未配置本机 Codex 程序')
  check(state.provider !== 'compatible' || installed.externalBaseUrl,'请先用本机安装工具登记兼容接口地址')
  let service
  try { service = http.profile({ get:key=>installed[key] }) }
  catch { throw new Notice('请检查本机服务地址与模型名称') }
  return { ...service, codex:config.codex, rg:config.rg, confidenceThreshold:state.confidenceThreshold,
    cacheDays:state.cacheDays, getSecret:async key=>(await readJson(path.join(config.dataDir,'credentials.json'),{}))[key] }
}
