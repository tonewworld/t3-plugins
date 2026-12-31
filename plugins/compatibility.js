// Run before importing the web application. An offered update is not an installed update.
export async function allowBoot(bridge, target, timeout = 6000) {
  let timer;
  try {
    const state = await Promise.race([
      bridge.getUpdateState(),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), timeout); }),
    ]);
    if (state?.currentVersion === target) return true;
  } catch {
    // Do not boot a potentially incompatible client if the desktop API changed.
  } finally {
    clearTimeout(timer);
  }

  const notice = document.createElement("p");
  notice.style.cssText = "position:fixed;inset:0;z-index:2147483647;padding:3em;background:Canvas;color:CanvasText";
  notice.textContent = "v3cork 与当前 T3 Code 暂不兼容，正在恢复官方前端。如未自动恢复，请选 View → Restore Bundled Frontend。";
  document.body.append(notice);
  try {
    await bridge.restoreBundledFrontend();
  } catch {
    notice.textContent = "当前版本无法自动恢复。请在桌面菜单选择 View → Restore Bundled Frontend。";
  }
  return false;
}
