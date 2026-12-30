import assert from "node:assert/strict";

// The pinned desktop's real SortableThreadRow and SidebarPointerSensor, with
// synthetic thread shells. Only the outer environment and backend are stubbed.
export async function checkSlots(page, disabled = false) {
  await page.evaluate(() => {
    const { R, DOM, I18n, Registry } = window.lib;
    const { slots, Row, layout, distance } = window.slotProbe;
    const h = R.createElement;
    const host = document.createElement("div");
    host.id = "board";
    host.dataset.slot = "scroll-area-viewport";
    host.style.cssText = "position:fixed;top:20px;left:20px;width:300px;height:575px;overflow:auto;z-index:9999;background:var(--sidebar);";
    document.body.append(host);
    const root = DOM.createRoot(host);
    const dragRef = { current: null };
    const sensor = { distance, onAttach() {}, onFinish() { dragRef.current = null; },
      onMove: p => p.x > 320, onDrop: p => p.x > 320 };
    const noop = () => {};
    const stamp = new Date().toISOString();
    function Board({ keys }) {
      const sections = new Map(keys.map(k => [k, "active"]));
      const list = slots.useSlots(R, keys, sections, new Map(), "fixture", false);
      const items = list.project(keys.map(key => ({ kind: "thread", key, section: "active" })));
      return h("ul", { className: "relative flex flex-col gap-px" },
        items.map(item => {
          if (item.kind === "empty-slot") return slots.empty(R, item);
          const { key } = item;
          const id = key.slice(6);
          return h(Row, {
            key, sortableId: key, contextDrag: true, sortableDisabled: false,
            localSlot: list.byKey.get(key), localSensor: sensor, localDragRef: dragRef,
            isActive: id === "alpha", preview: true,
            thread: {
              id, environmentId: "local", title: id, projectId: "test", worktreePath: null,
              modelSelection: { instanceId: "codex", model: "test" }, branch: null,
              linkedPullRequest: null, providerInstanceHistory: [], pullRequests: [], runtime: null, latestRun: null, createdAt: stamp,
              updatedAt: stamp, lastVisitedAt: stamp, archivedAt: null,
            },
            layout, variant: "card", section: "active", variantAction: "settle",
            project: null, environmentLabel: null, projectDisplayName: "Test",
            providerEntryByInstanceId: new Map(), dropVerb: null, sweepAction: null,
            jumpLabel: null, wokeAt: null, onAcknowledgeWoke: noop,
            onThreadClick: () => { window.opened = key; }, onContextMenu: noop,
          });
        }));
    }
    window.showBoard = ids => root.render(h(I18n, null, h(Registry, null,
      h(Board, { keys: ids.map(id => "local:" + id) }))));
    window.hideBoard = () => { root.unmount(); host.remove(); };
    window.showBoard(["alpha", "beta", "gamma"]);
  });
  const board = page.locator("#board");
  const slot = index => board.locator('[data-t3-slot="' + index + '"]');
  if (disabled) {
    await board.locator("[data-thread-item]").first().waitFor();
    assert.equal(await board.locator("[data-t3-slot]").count(), 0);
    await page.evaluate(() => window.hideBoard());
    return;
  }
  await slot(0).waitFor();
  await page.waitForFunction(() => document.querySelector("#board [data-t3-empty]") &&
    getComputedStyle(document.querySelector("#board [data-t3-empty]")).display === "none");
  const frame = slot(1).locator("[data-sidebar-row]");
  assert.equal(await frame.evaluate(el => getComputedStyle(el).outlineStyle), "solid");
  const center = async row => {
    const { x, y, width, height } = await row.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const drag = async (from, to) => {
    const [x, y] = await center(slot(from));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 12, { steps: 3 });
    await board.locator("[data-t3-placing]").waitFor();
    await page.mouse.move(...await center(slot(to)), { steps: 4 });
  };
  const position = async (id, index) => {
    await slot(index).locator('[data-sidebar-row="local:' + id + '"]').waitFor();
  };
  await drag(1, 4);
  assert.equal(await page.locator("[data-t3-ghost] span:first-child").innerText(), "beta");
  assert.equal(await slot(3).evaluate(el => getComputedStyle(el, "::before").borderStyle), "dashed");
  assert.equal(await board.locator("[data-t3-slot]").count(), 32);
  await page.mouse.up();
  await position("beta", 4);
  await position("gamma", 2);
  assert.equal(await slot(1).evaluate(el => getComputedStyle(el, "::before").borderTopWidth), "0px");
  assert.equal((await slot(1).boundingBox()).height, (await slot(0).boundingBox()).height);
  await drag(0, 2);
  await page.mouse.up();
  await position("gamma", 0);
  await position("alpha", 2);
  await drag(2, 1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await position("alpha", 2);
  assert.equal(await page.locator("[data-t3-placing], [data-t3-ghost]").count(), 0);
  await page.evaluate(() => window.showBoard(["new", "beta", "alpha", "gamma"]));
  await position("new", 1);
  await position("gamma", 0);
  await page.evaluate(() => window.showBoard(["second", "new", "beta", "alpha"]));
  await position("second", 0);
  await position("new", 1);
  await position("beta", 4);
  await position("alpha", 2);
  assert.equal(await page.evaluate(() => window.opened), undefined);
  await drag(2, 4);
  await page.mouse.move(156, 588);
  await page.waitForFunction(() => document.querySelector("#board").scrollTop > 350);
  await page.mouse.move(156, 300);
  const end = await board.locator("[data-t3-target]").getAttribute("data-t3-slot");
  assert.ok(Number(end) > 5);
  await page.mouse.up();
  await position("alpha", Number(end));
  await slot(4).locator("[data-sidebar-row]").click();
  assert.equal(await page.evaluate(() => window.opened), "local:beta");
  await page.evaluate(() => window.hideBoard());
  console.log("native sidebar cards: gaps, swap, cancel, scroll, click and membership changes ok");
}
