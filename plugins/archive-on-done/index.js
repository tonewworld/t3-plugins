// Use the native archive action. It checks the runtime, handles navigation and offers Undo.
// Never run this against a list, an automatic settlement, or existing settled threads.
export async function archiveOne({ target, archive, confirm, pending, key, failed }) {
  if (pending.has(key)) return;
  pending.add(key);
  try {
    if (confirm && !await confirm()) return;
    const result = await archive(target);
    if (result?._tag === "Failure") failed(result);
  } finally {
    pending.delete(key);
  }
}
