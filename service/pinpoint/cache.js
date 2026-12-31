'use strict';
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const bucket = 'choices-v1.json';
const LIMIT = 512;
const HOT_LIMIT = 96;
const DAY = 86400000;
const fingerprint = /^[a-f0-9]{64}$/;
function validEntry(entry) {
  if (!Array.isArray(entry) || entry.length !== 2 || !Array.isArray(entry[1])) return false;
  const [key, [hash, ids, touched]] = entry;
  return typeof key === 'string' && fingerprint.test(key) && typeof hash === 'string' && fingerprint.test(hash)
    && Array.isArray(ids) && ids.length <= 80
    && ids.every(i => Number.isInteger(i) && i > 0 && i <= 80)
    && (touched === undefined || (Number.isSafeInteger(touched) && touched > 0));
}
// VS Code provides a private per-workspace storage directory. Only touch this
// small file after the extension's first command, never the user's repositories.
function localStore(dir, onError) {
  let pending = Promise.resolve();
  return {
    get(name, fallback, validate) {
      try {
        const file = path.join(dir, name);
        const info = fs.statSync(file);
        if (info.size > 256 * 1024) throw new Error('缓存超过大小限制');
        const entries = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!Array.isArray(entries)) throw new Error('缓存格式无效');
        if (validate) return entries.slice(-LIMIT).filter(validate);
        // v0.1.1 did not record access times. Preserve those choices using file mtime.
        return entries.slice(-LIMIT).filter(validEntry).map(([key, [hash, ids, touched]]) =>
          [key, [hash, ids, touched ?? Math.trunc(info.mtimeMs)]]);
      } catch (e) {
        if (e.code !== 'ENOENT') onError(e);
        return fallback;
      }
    },
    update(name, data) {
      const file = path.join(dir, name);
      const write = async () => {
        if (!data) return fs.promises.rm(file, {force:true});
        await fs.promises.mkdir(dir, {recursive:true});
        const tmp = file + '.' + randomUUID();
        try {
          await fs.promises.writeFile(tmp, JSON.stringify(data), {mode:0o600});
          await fs.promises.rename(tmp, file);
        } finally { await fs.promises.rm(tmp, {force:true}); }
      };
      pending = pending.then(write, write);
      return pending;
    }
  };
}
function queryKey(input, options) {
  const { mode, symbol, file, row, col, source, roots, dirty } = input;
  const parts = [roots, mode, file, row, col, symbol, source, dirty, options.model, options.effort];
  if (options.provider && options.provider !== 'codex') parts.push(options.provider, options.url);
  if (input.exclude?.length) parts.push(input.exclude);
  if (mode === 'definition') parts.push(options.confidenceThreshold ?? 85);
  if (input.confirmed?.length) parts.push('confirmed-calls-v1', input.confirmed);
  // Before retrieval we cannot tell which candidate-dependent rules will
  // match. Partition hot results by the active rules for this mode.
  if (options.rules?.length) parts.push('project-semantics-v1', options.rules);
  return digest(parts);
}

// Disk: only fingerprints and selected IDs. Always re-run local retrieval on
// first use after restart, then bind IDs to the current, verified candidates.
// Memory: only hot locations (no source lines). Discard on any Lua file event.
function touch(map, key, value) {
  map.delete(key);
  map.set(key, value);
}

class JumpCache {
  constructor(state, onError, now = Date.now) {
    this.state = state;
    this.onError = onError;
    this.now = now;
    this.hot = new Map();
    this.disk = new Map(state.get(bucket, []));
    this.epoch = 0;
    this.days = 30;
  }
  invalidate() {
    this.epoch++;
    this.hot.clear();
  }
  async clear() {
    this.invalidate();
    this.disk.clear();
    await this.state.update(bucket, undefined);
  }
  async save() {
    try { await this.state.update(bucket, this.disk.size ? [...this.disk] : undefined); }
    catch (e) { this.onError(e); }
  }
  async prune(days = this.days) {
    this.days = days;
    const now = this.now();
    let changed = false;
    for (const [k, [, , last]] of this.disk) {
      if (now - last >= days * DAY || last > now + DAY) {
        this.disk.delete(k);
        this.hot.delete(k);
        changed = true;
      }
    }
    if (changed) await this.save();
  }
  info() {
    return { memory: this.hot.size, memoryLimit: HOT_LIMIT, entries: this.disk.size, limit: LIMIT,
      bytes: this.disk.size ? Buffer.byteLength(JSON.stringify([...this.disk])) : 0, days: this.days };
  }
  memory(key) {
    const hit = this.hot.get(key);
    if (!hit) return;
    touch(this.hot, key, hit);
    const [hash, ids] = this.disk.get(key);
    touch(this.disk, key, [hash, ids, this.now()]);
    // Hits needn't wait for I/O. localStore serializes saves and manual clears.
    void this.save();
    return hit;
  }
  async store(key, inputDigest, ids, result, epoch) {
    // All known calls can be outside the capped candidate list. They are
    // recomputed from this document on restart, never stored as source text.
    if ((!ids.length && !result.confirmed) || this.epoch !== epoch) return;
    const { locations, total, retained, decision, confidence, confirmed, ruleCount, skippedRules } = result;
    // Extra same-file calls can exceed the model's 80-slot cap. Keep the
    // previous memory bound and rebuild large lists from the buffer instead.
    if (locations.length <= 80) {
      touch(this.hot, key, { locations, total, retained, decision, confidence, confirmed, ruleCount, skippedRules });
      if (this.hot.size > HOT_LIMIT) this.hot.delete(this.hot.keys().next().value);
    } else this.hot.delete(key);
    touch(this.disk, key, [inputDigest, ids, this.now()]);
    while (this.disk.size > LIMIT) {
      const oldest = this.disk.keys().next().value;
      this.disk.delete(oldest);
      this.hot.delete(oldest);
    }
    await this.save();
  }
}
module.exports = { digest, queryKey, JumpCache, localStore, touch, DAY };
