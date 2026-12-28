// One local namespace. Only preference values are stored, never prompt text.
const prefix = "t3-plugins:v1:";
const listeners = new Set();
const volatile = new Map();

export function read(key) {
  if (volatile.has(key)) return volatile.get(key);
  try { return localStorage.getItem(prefix + key); } catch { return null; }
}

function notify() {
  for (const listener of listeners) listener();
}

export function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(prefix + key);
    else localStorage.setItem(prefix + key, value);
    volatile.delete(key);
  } catch {
    volatile.set(key, value);
  }
  notify();
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

globalThis.addEventListener?.("storage", event => {
  if (event.key === null || event.key.startsWith(prefix)) notify();
});
