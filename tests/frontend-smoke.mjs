// Optional offline test for the pinned desktop adapter. All instrumentation exists
// only in the isolated browser. Never connect this test to a real T3 backend.
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ?? "playwright"
);
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { checkSlots } from "./slots-smoke.mjs";
const folder = path.resolve(process.argv[2]);
const base = "https://t3-plugins.invalid";
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    "--disable-gpu",
    "--renderer-process-limit=1",
    "--js-flags=--max-old-space-size=210",
  ],
});
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(6500);
  let bad = [];
  page.on("pageerror", (err) => {
    console.log("pageerror", err.stack?.slice(0, 850) ?? err.message);
    bad.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("net::ERR_FAILED"))
      console.log("error", msg.text().slice(0, 160));
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    let f = path.resolve(
      folder,
      "." + (url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (url.origin !== base || !f.startsWith(folder + "/") || !fs.existsSync(f))
      return route.abort();
    if (
      f.endsWith(".js") &&
      /\/(ChatView-|ChatMarkdown-|usagePagePreferences-|_chat.settings.appearance-|main-)/.test(
        f,
      )
    ) {
      let js = fs.readFileSync(f, "utf8");
      if (f.includes("/main-")) {
        for (const marker of ["pinned-header", "pinned-divider", "active-placeholder"])
          assert.ok(js.includes("case`" + marker + "`:if(localFlags.threadSlots)break;"));
        assert.ok(js.includes("isPinned:!localFlags.threadSlots&&t.pinnedAt!=null"));
        assert.ok(js.includes("pinning:!localFlags.threadSlots&&f"));
        // Exercise the exact compiled single-thread action against stubbed host functions.
        const action = js.slice(
          js.indexOf(
            "ga=(e,t)=>{let n=t===void 0?{}:t;(async()=>{let t=Kf(e);",
          ),
          js.indexOf(",_a=us(ga),va,ya;"),
        );
        assert.ok(action.startsWith("ga="));
        js +=
          '\nwindow.tryDone=()=>{const vt={current:new Set()},Kf=e=>e.threadId,D=false,W=async e=>{window.archived=e.threadId;return {_tag:"Success"}},' +
          action +
          ';ga({threadId:"synthetic"})};';
      }
      if (f.includes("/main-"))
        js += "\nwindow.lib={R:Z,DOM:E6,I18n:fu,Registry:rl};" +
          "\nwindow.slotProbe={slots:localSlots,Row:F_e,layout:gi({}),distance:VX};";
      if (f.includes("/usagePagePreferences-"))
        js += "\nwindow.limitsProbe={pool:$t,collect:s};";
      if (f.includes("/ChatMarkdown-")) {
        // Supply the synthetic host's scope. Keep the real parser, workspace
        // resolution, chip/anchor and mouse handlers from the installed bundle.
        assert.ok(js.includes('const localCanOperate=id=>y(id,"orchestration:operate");'));
        js = js.replace('localCanOperate=id=>y(id,"orchestration:operate")',
          'localCanOperate=id=>id==="local"');
        js += "\nwindow.linkProbe={parse:V1,makeChip:x4};";
      }
      if (f.includes("/ChatView-")) {
        assert.ok(js.includes('"thread.pin":localFlags.threadSlots?()=>false:Yt'));
        assert.doesNotMatch(js, /LocalAutoPicker|localAuto|localRoute|localSelect\(|data-t3-auto|auto-reasoning/);
        assert.ok(js.includes("modelSelection:Lt,titleSeed:Gn,"));
        assert.ok(js.includes("t.saveEdit({modelSelection:Lt,prompt:Ht,"));
        assert.ok(js.includes("Lt.options),Jn=null;"));
      }
      if (f.includes("/ChatView-"))
        js +=
          "\nwindow.chatProbe={store:r1,read:n_,toggle:mw,scope:Uu,composer:xq};";
      if (f.includes("/_chat.settings.appearance-"))
        js +=
          "\nwindow.appearanceProbe={react:localReact(),row:Xt,select:Qt,trigger:Zt,value:nn,popup:tn,item:$t,settings:LocalDetails,extras:LocalSettings,toggle:Ft};";
      return route.fulfill({ contentType: "text/javascript", body: js });
    }
    return route.fulfill({ path: f });
  });
  await page.routeWebSocket(/.*/, (ws) => ws.close());
  await page.addInitScript(() => {
    if (localStorage.getItem('t3-plugins:v1:enable:vscodeLinks') === null)
      localStorage.setItem('t3-plugins:v1:enable:vscodeLinks','1');
    localStorage.setItem('t3-plugins:v1:auto:["local:test","codex","test"]', "xhigh|default");
    localStorage.setItem("t3-plugins:v1:keep", "1");
    window.desktopBridge = {
      getUpdateState: async () => {
        delete window.desktopBridge;
        return { currentVersion: "0.1.18" };
      },
    };
  });
  await page.goto(base);
  await page.waitForFunction(() => !!window.lib);
  console.log("boot ok");
  await checkSlots(page);
  assert.deepEqual(
    await page.evaluate(async () => {
      await import("/assets/ChatView-C7QGXF8Z.js");
      await import("/assets/_chat.settings.appearance-BL3k4r88.js");
      const { R, DOM } = window.lib,
        { store, read, toggle, scope } = window.chatProbe;
      const r = { threadId: "test", environmentId: "local" },
        key = scope(r);
      const open = () =>
        read(store.getState().threadPanelVisibilityByThreadKey, r, "inline");
      const vis = [open()];
      toggle(r, "inline", window)();
      vis.push(open());
      toggle(r, "inline", window)();
      vis.push(open());
      const host = document.createElement("section");
      host.dataset.testComposer = "";
      document.body.prepend(host);
      const d = DOM.createRoot(host);
      const s = {
        instanceId: "codex",
        model: "test",
        options: [{ id: "reasoningEffort", value: "xhigh" }],
      };
      const controls = {
        routeThreadRef: r,
        selectedModelSelection: s,
        selectedProvider: "codex",
        multipleModelSelections: null,
        selectedProviderModels: [
          {
            slug: "test",
            capabilities: {
              optionDescriptors: [
                {
                  id: "reasoningEffort",
                  type: "select",
                  options: ["medium", "high", "xhigh", "persistent"].map((id) => ({ id })),
                },
                {
                  id: "serviceTier", type: "select", currentValue: "default",
                  options: [{ id: "default", label: "Standard" }, { id: "priority", label: "Fast" }],
                },
              ],
            },
          },
        ],
      };
      window.fixture = { d, controls, r };
      return [
        typeof R.createElement,
        typeof window.appearanceProbe.react.useState,
        typeof window.appearanceProbe.row,
        key,
        vis,
      ];
    }),
    ["function", "function", "function", "local:test", [false, true, false]],
  );
  assert.deepEqual(
    await page.evaluate(async () => {
      const { write } = await import("/plugins/preferences.js");
      const { store, read, toggle } = window.chatProbe,
        { r } = window.fixture;
      const open = () =>
        read(store.getState().threadPanelVisibilityByThreadKey, r, "inline");
      write("details", "hidden");
      toggle(r, "inline", window)();
      const a = open();
      write("details", "stock");
      const b = open();
      return { hidden: a, stock: b };
    }),
    { hidden: false, stock: true },
  );

  await page.evaluate(() => {
    const { d } = window.fixture;
    const { R } = window.lib;
    const { settings, ...props } = window.appearanceProbe;
    d.render(
      R.createElement(
        window.lib.I18n,
        null,
        R.createElement(
          window.lib.Registry,
          null,
          R.createElement(settings, props),
          R.createElement(props.extras, props),
        ),
      ),
    );
  });
  const menu = page.getByRole("combobox", { name: "Quiet Details" });
  await menu.waitFor();
  console.log("menu", await menu.textContent());
  await menu.click({ force: true });
  await page.getByRole("option", { name: "完全隐藏" }).click({ force: true });
  await page.waitForFunction(
    () => localStorage.getItem("t3-plugins:v1:details") === "hidden",
  );
  console.log("selection", await menu.textContent());
  const toggle = page.getByRole("switch", { name: "隐藏语音输入" });
  await toggle.waitFor();
  await toggle.click({ force: true });
  await page.waitForFunction(
    () => localStorage.getItem("t3-plugins:v1:enable:mic") === "0",
  );
  console.log("native preference switch ok");
  const slotsToggle = page.getByRole("switch", { name: "会话插槽" });
  assert.ok(await slotsToggle.isChecked());
  await slotsToggle.click({ force: true });
  await page.waitForFunction(() =>
    localStorage.getItem("t3-plugins:v1:enable:threadSlots") === "0");

  const codeToggle = page.getByRole("switch", { name: "用 VS Code 打开代码链接" });
  assert.ok(await codeToggle.isChecked());
  await codeToggle.click({ force: true });
  await page.waitForFunction(() =>
    localStorage.getItem("t3-plugins:v1:enable:vscodeLinks") === "0");

  async function renderLinks() {
    await page.evaluate(async () => {
      await import("/assets/ChatMarkdown-BcFG7Ecq.js");
      const { R, DOM, I18n, Registry } = window.lib;
      const { makeChip, parse } = window.linkProbe;
      const root = "/work", ref = { environmentId: "local", threadId: "test" };
      const calls = window.linkCalls = [];
      const record = kind => async value => {
        calls.push([kind, value]);
        return { _tag: "Success" };
      };
      const chip = makeChip(
        true, "local", true, true, ["cursor", "vscode"], root, new Map(), "light", ref,
        true, null, "Open in Cursor", undefined, null, null, false, null, null,
        null, () => null, record("panel"), record("preferred"), record("editor"),
        async file => file.basename === "Main.cs" ? "src/Main.cs" : null,
      );
      const host = document.createElement("section");
      host.id = "links";
      document.body.prepend(host);
      const link = (href, text) => chip(parse(href, root, root), href, true, undefined, text);
      DOM.createRoot(host).render(R.createElement(I18n, null, R.createElement(Registry, null,
        link("/work/图 集/Task.lua:21:4"), link("Main.cs#L9-L15", "Go to source"),
        link("/work/notes.md", "Read notes"), link("/other/project/index.js", "Other project"))));
    });
    await page.locator("#links a").first().waitFor();
  }
  await renderLinks();
  const links = page.locator("#links a");
  await links.nth(0).click({ force: true });
  await links.nth(1).click({ force: true });
  await links.nth(2).click({ force: true });
  await links.nth(3).click({ force: true });
  await links.nth(0).click({ force: true, modifiers: ["ControlOrMeta"] });
  assert.deepEqual(await page.evaluate(() => window.linkCalls.map(([kind, value]) =>
    kind === "panel" ? [kind, value.basename] : [kind, value])), [
    ["editor", { environmentId: "local", input: {
      editor: "vscode", cwd: "/work/图 集/Task.lua", position: { line: 21, column: 4 },
    }}],
    ["editor", { environmentId: "local", input: {
      editor: "vscode", cwd: "/work/src/Main.cs", position: { line: 9, column: undefined },
    }}],
    ["panel", "notes.md"],
    ["editor", { environmentId: "local", input: {
      editor: "vscode", cwd: "/other/project/index.js", position: { line: undefined, column: undefined },
    }}],
    ["preferred", "/work/图 集/Task.lua:21:4"],
  ]);
  console.log("VS Code chip, labelled link, workspace lookup and native overrides ok");

  await page.evaluate(() => {
    const { d, controls } = window.fixture;
    const { R, I18n, Registry } = window.lib;
    const full = {
      ...controls,
      environmentId: "local",
      routeKind: "server",
      selectedInstanceId: "codex",
      selectedModel: "test",
      selectedModelForPickerWithCustomFallback: "test",
      effortDisplay: "label",
      multipleModelsEnabled: false,
      compatibleRuntimeMode: "full-access",
      defaultRuntimeMode: "full-access",
      compatibleRuntimeModeOptions: [],
      handleRuntimeModeChange: () => {},
      onProviderModelSelect: () => {},
      modelOptionsByInstance: new Map(),
      providerInstanceEntries: [],
      keybindings: [],
      onModelPickerOpenChange: () => {},
      getModelDisabledReason: () => null,
      restingHiddenBlockCount: 0,
      iconOnlyBlockCount: 0,
      promptUltrathink: {},
      onPromptEdit: () => {},
    };
    d.render(
      R.createElement(
        I18n,
        null,
        R.createElement(
          Registry,
          null,
          R.createElement(window.chatProbe.composer, full),
        ),
      ),
    );
  });
  await page.locator("section[data-test-composer] button").first().waitFor();
  assert.equal(await page.locator("[data-t3-auto]").count(), 0);
  assert.deepEqual(await page.evaluate(() => [
    localStorage.getItem('t3-plugins:v1:auto:["local:test","codex","test"]'),
    localStorage.getItem("t3-plugins:v1:keep"),
  ]), [null, "1"]);
  await page.evaluate(() => window.tryDone());
  await page.waitForFunction(() => window.archived === "synthetic");
  console.log("native composer without Auto and archive handler ok");
  await page.evaluate(async () => {
    await import("/assets/usagePagePreferences-CMY9CT-f.js");
    await import("/assets/_chat.usage-d6FyXuyL.js");
    const { R, I18n, Registry } = window.lib;
    const { d } = window.fixture;
    const { pool, collect } = window.limitsProbe;
    const presentations = new Map([
      [
        "local",
        {
          entry: { target: { label: "Local" } },
          serverConfig: {
            providers: [],
            usageLimitSources: [
              {
                kind: "hub",
                id: "test",
                label: "Test",
                accounts: [
                  {
                    driver: "codex",
                    id: "account1",
                    plan: "ChatGPT Pro 100 Subscription",
                    usageLimits: {
                      checkedAt: new Date().toISOString(),
                      windows: [
                        {
                          kind: "weekly",
                          id: "secondary",
                          usedPercent: 28,
                          label: "Weekly",
                          resetsAt: new Date(
                            Date.now() + 3600000,
                          ).toISOString(),
                        },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
    ]);
    d.render(
      R.createElement(
        I18n,
        null,
        R.createElement(
          Registry,
          null,
          R.createElement(pool, { presentations, now: Date.now() }),
        ),
      ),
    );
  });
  const title = page.getByText("ChatGPT Pro 100 Subscription", { exact: true });
  await title.waitFor();
  assert.equal(await title.count(), 1);
  assert.equal(await page.getByText("Weekly", { exact: true }).count(), 0);
  assert.equal(await page.getByRole("region", { name: "ChatGPT 每周额度" }).count(), 0);
  const card = title.locator("../..");
  assert.match(await card.innerText(), /72%/);
  assert.match(await card.innerText(), /重置于 \d+月\d+日 \d{2}:\d{2}/);
  console.log("native weekly card", await card.innerText());
  await page.reload();
  await page.waitForFunction(() => !!window.lib);
  await checkSlots(page, true);
  assert.deepEqual(await page.evaluate(async () => {
    const { arrange } = await import("/plugins/thread-slots/layout.js");
    const raw = localStorage.getItem("t3-plugins:v1:slots:fixture");
    const saved = arrange(["local:new", "local:beta", "local:alpha", "local:second"], raw);
    return [saved.rows.slice(0, 5), saved.rows.indexOf("local:alpha") > 5];
  }), [["local:second", "local:new", null, null, "local:beta"], true]);
  await renderLinks();
  await links.first().click({ force: true });
  assert.deepEqual(await page.evaluate(() => window.linkCalls.map(([kind]) => kind)), ["panel"]);
  console.log("VS Code switch off => native preview");
  await page.addInitScript(() => {
    window.simulateUpgrade = () => {
      window.desktopBridge = {
        getUpdateState: async () => ({ currentVersion: "0.1.19" }),
        restoreBundledFrontend: async () => {
          window.restoredOriginal = true;
        },
      };
    };
  });
  await page.route(base + "/plugins/start.js", async (route) => {
    const js = fs.readFileSync(folder + "/plugins/start.js", "utf8");
    return route.fulfill({
      contentType: "text/javascript",
      body: "window.simulateUpgrade();\n" + js,
    });
  });
  await page.reload();
  await page.waitForFunction(() => window.restoredOriginal);
  assert.equal(await page.evaluate(() => !!window.lib), false);
  console.log(
    "simulated desktop update => restored original, old main module never ran",
  );
  console.log("errors", bad.length);
  assert.equal(bad.length, 0);
} finally {
  await browser.close();
}
