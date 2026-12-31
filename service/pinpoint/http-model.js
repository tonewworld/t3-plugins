'use strict';
const fs = require('node:fs');
const { resolverFile } = require('./semantics');
const { digest } = require('./cache');

function endpoint(base) {
  let u;
  try { u = new URL(base); } catch { throw new Error('请填写有效的模型服务 Base URL'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.username || u.password || u.search || u.hash ||
      (u.protocol !== 'https:' && !(local && u.protocol === 'http:'))) {
    throw new Error('Base URL 仅允许 HTTPS 或本机 HTTP，不能包含密钥、查询参数或片段');
  }
  u.pathname = u.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '') + '/chat/completions';
  return { url: u.href, modelsUrl: new URL('../models', u).href, local, secret: 'apiKey.' + digest(u.href) };
}

function profile(cfg, provider = cfg.get('provider')) {
  if (provider === 'codex') return { provider, model: cfg.get('model'), effort: cfg.get('effort') };
  const presets = {
    magpie: [cfg.get('magpieBaseUrl'), cfg.get('magpieModel')],
    deepseek: ['https://api.deepseek.com', 'deepseek-flash'],
    compatible: [cfg.get('externalBaseUrl'), cfg.get('externalModel')]
  };
  if (!Object.hasOwn(presets, provider)) throw new Error('未知模型服务');
  const [base, id] = presets[provider];
  const model = id.trim();
  if (!model || /[\s\x00-\x1f]/.test(model)) throw new Error('请在用户设置填写有效的模型 ID');
  const flash = provider === 'deepseek' || (provider === 'magpie' && /(?:^|\/)deepseek-(?:v4(?:\.1)?-)?flash$/i.test(model));
  const effort = flash ? 'disabled' : provider === 'magpie' && /^codex\/gpt-/.test(model) ? cfg.get('effort') : 'default';
  return { provider, model, effort, ...endpoint(base) };
}

// Avoid forwarding prompts or keys across redirects. Never display a response
// body in an error: gateways sometimes include the original request.
async function request(options, signal, body) {
  const { url, secret, local, getSecret } = options;
  const key = await getSecret(secret);
  signal.throwIfAborted();
  if (!key && !local) throw new Error('请先使用本机安装工具设置当前服务的 API Key');
  const headers = { Accept: 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  if (body) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(body ? url : options.modelsUrl, {
      method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body), signal, redirect: 'error'
    });
  } catch {
    signal.throwIfAborted();
    throw new Error('模型服务连接失败，请检查网关和 Base URL（不跟随重定向）');
  }
  if (!response.ok) {
    await response.body?.cancel();
    const hint = { 401:'请检查 API Key', 402:'余额不足', 403:'访问受限', 404:'请检查地址和模型 ID', 429:'请求过多，请稍后重试' };
    throw new Error('模型服务 HTTP ' + response.status + ' · ' + (hint[response.status] || '请检查服务配置'));
  }
  try {
    const chunks = [];
    let size = 0;
    for await (const bytes of response.body) {
      if ((size += bytes.length) > (body ? 256 : 2048) * 1024) throw new Error();
      chunks.push(bytes);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    signal.throwIfAborted();
    throw new Error('模型服务响应过大或未返回有效 JSON');
  }
}

async function listModels(options, signal) {
  const response = await request(options, signal);
  const models = Array.isArray(response?.data) ? response.data.map(m => m?.id)
    .filter(id => typeof id === 'string' && id.length <= 256 && /^[^\s\x00-\x1f]+$/.test(id)) : [];
  if (!models.length) throw new Error('网关未返回可用模型，请在用户设置手动填写模型 ID');
  return [...new Set(models)];
}

async function chooseHttp(payload, options, signal) {
  const instructions = fs.readFileSync(resolverFile(payload, options.dataModel), 'utf8');
  const body = { model: options.model, stream: false, messages: [
    { role: 'system', content: instructions }, { role: 'user', content: JSON.stringify(payload) }
  ] };
  if (options.effort === 'disabled') {
    body.thinking = { type: 'disabled' };
    body.response_format = { type: 'json_object' };
    body.max_tokens = 512;
  } else if (options.provider === 'magpie' && options.effort !== 'default') {
    body.reasoning_effort = options.effort;
  }
  const response = await request(options, signal, body);
  try {
    const choice = response.choices[0];
    if (choice.finish_reason && choice.finish_reason !== 'stop') throw new Error();
    const result = JSON.parse(choice.message.content);
    if (!Array.isArray(result.ids) || result.ids.length > payload.candidates.length) throw new Error();
    return { ids: result.ids, confidence: result.confidence };
  } catch {
    throw new Error('模型响应不完整或没有返回有效的候选编号 JSON');
  }
}

module.exports = { endpoint, profile, listModels, chooseHttp };
