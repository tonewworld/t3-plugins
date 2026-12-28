// Optional offline test for the pinned desktop adapter. All instrumentation exists
// only in the isolated browser. Never connect this test to a real T3 backend.
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ?? "playwright"
);
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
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
    console.log("pageerror", err.message.slice(0, 240));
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
      /\/(ChatView-|usagePagePreferences-|_chat.settings.appearance-|main-)/.test(
        f,
      )
    ) {
      let js = fs.readFileSync(f, "utf8");
      if (f.includes("/main-")) {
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
        js += "\nwindow.lib={R:Z,DOM:E6,I18n:fu,Registry:rl};";
      if (f.includes("/usagePagePreferences-"))
        js += "\nwindow.limitsProbe={pool:$t,collect:s};";
      if (f.includes("/ChatView-")) {
        // Execute both original adapter expressions, including the late run lookup.
        const routeExpr = js.match(/localRoute=(.*?),\{images:Rt,/)[1];
        const selectExpr = js.match(/localSelect=(.*?),Tn=d_/)[1];
        const finalExpr = js.match(/modelSelection:(V\?localDraft:localSelect\(\)),titleSeed:Gn/)[1];
        js += `
          window.trySend=(E,Lt,Ft,ut,{phase:de="ready",mode:st="auto",runs=[],draft:V=false,formatted:un=ut}={})=>{
            const Nt="codex",xt=null,gn=st,lt="foreground",_n=false,hn=false,at=null,ot=null,
              t={},Xt=undefined,ht=false,n=null,r=[],W=!V,m="local",h={id:"test",modelSelection:Lt},
              _l={get:()=>({projection:{runs}})},N_={quietThreadAtom:ref=>ref},
              localRoute=${routeExpr},localSelect=${selectExpr},localDraft=V?localSelect():null;
            return ${finalExpr};
          };`;
      }
      if (f.includes("/ChatView-"))
        js +=
          "\nwindow.chatProbe={R:Z,store:r1,read:n_,toggle:mw,scope:Uu,composer:xq,modelPicker:LocalAutoPicker,drafts:Pa};";
      if (f.includes("/_chat.settings.appearance-"))
        js +=
          "\nwindow.appearanceProbe={react:localReact(),row:Xt,select:Qt,trigger:Zt,value:nn,popup:tn,item:$t,settings:LocalDetails,extras:LocalSettings,toggle:Ft};";
      return route.fulfill({ contentType: "text/javascript", body: js });
    }
    return route.fulfill({ path: f });
  });
  await page.routeWebSocket(/.*/, (ws) => ws.close());
  await page.addInitScript(() => {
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
  assert.deepEqual(
    await page.evaluate(async () => {
      await import("/assets/ChatView-C7QGXF8Z.js");
      await import("/assets/_chat.settings.appearance-BL3k4r88.js");
      const { R, DOM } = window.lib,
        { store, read, toggle, scope, modelPicker } = window.chatProbe;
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
      document.body.prepend(host);
      const d = DOM.createRoot(host);
      const s = {
        instanceId: "codex",
        model: "test",
        options: [{ id: "reasoningEffort", value: "xhigh" }],
      };
      const controls = {
        routeThreadRef: r,
        localPrompt: "解释一下这段函数",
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
      const draft = (fn) =>
        fn({ getComposerDraft: () => ({ prompt: "解释一下这段函数" }) });
      draft.getState = () => ({
        setProviderModelOptions: (t, p, o) => (window.restored = o),
      });
      d.render(
        R.createElement(modelPicker, {
          react: R,
          picker: R.createElement("span", null, "model"),
          scope: key,
          controls,
          drafts: draft,
          apply: () => {},
        }),
      );
      window.fixture = { d, key, s, controls, r };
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
  const button = page.getByRole("button", { name: "Auto Reasoning" });
  await button.click({ force: true });
  await page.waitForFunction(() =>
    document.querySelector("[data-t3-auto]")?.textContent.includes("Medium"),
  );
  console.log("auto", await button.textContent());
  await button.click({ force: true });
  assert.deepEqual(await page.evaluate(() => window.restored), [
    { id: "serviceTier", value: "default" },
    { id: "reasoningEffort", value: "xhigh" },
  ]);
  console.log("restore OK");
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

  await page.evaluate(() => {
    const { d, controls, r } = window.fixture;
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
    window.renderControls = (props) => d.render(
      R.createElement(
        I18n,
        null,
        R.createElement(
          Registry,
          null,
          R.createElement(window.chatProbe.composer, { ...full, ...props }),
        ),
      ),
    );
    window.renderControls({});
  });
  await button.waitFor();
  console.log("native ComposerControlsBar", await button.textContent());
  await button.click({ force: true });
  await page.waitForFunction(
    () =>
      document.querySelector("[data-t3-auto]")?.getAttribute("aria-pressed") ===
      "true",
  );

  console.log("native Auto activated");
  for (const [prompt, label, effort, speed] of [
    ["解释这段代码", "Medium", "medium", "default"],
    ["修复这里", "High", "high", "default"],
    ["修复跨天异常", "XHigh", "xhigh", "default"],
    ["快速帮我看", "Medium + Fast", "medium", "priority"],
    ["请用 Fast 和 Persistent 模式", "Persistent + Fast", "persistent", "priority"],
    ["解释一下", "Medium", "medium", "default"],
  ]) {
    await page.evaluate((localPrompt) => window.renderControls({ localPrompt }), prompt);
    await page.waitForFunction((label) =>
      document.querySelector("[data-t3-auto]")?.textContent === "Auto · " + label, label);
    const sent = await page.evaluate((prompt) => {
      const { key, s, controls } = window.fixture;
      return [true, false].map(draft => {
        const { options } = window.trySend(key, s, controls.selectedProviderModels,
          prompt, { draft, formatted: "跨仓库迁移".repeat(500) + prompt });
        return Object.fromEntries(options.map(({ id, value }) => [id, value]));
      });
    }, prompt);
    for (const actual of sent)
      assert.deepEqual(actual, { reasoningEffort: effort, serviceTier: speed });
  }
  console.log("live Auto previews match new and existing thread sends with quote context");
  await page.evaluate(() => window.renderControls({ localActive: true, localPrompt: "开启 Persistent" }));
  await page.waitForFunction(() =>
    document.querySelector("[data-t3-auto]")?.textContent === "Auto · 沿用本轮");
  assert.ok(await button.isDisabled());
  await page.evaluate(() => window.renderControls({
    localActive: { modelSelection: window.fixture.s }, localPrompt: "用快速模式解释",
  }));
  await page.waitForFunction(() =>
    document.querySelector("[data-t3-auto]")?.textContent === "Auto · 本轮 XHigh");
  assert.ok(await button.isDisabled());
  await page.evaluate(() => window.renderControls({ localActive: null, localPrompt: "修复问题" }));
  await page.waitForFunction(() =>
    document.querySelector("[data-t3-auto]")?.textContent === "Auto · High");
  assert.ok(await button.isEnabled());
  const result = await page.evaluate(() => {
    window.tryDone();
    const { key, s, controls } = window.fixture;
    const send = (args) => window.trySend(key, s, controls.selectedProviderModels,
      "用 Persistent 和 Fast 模式", args);
    const running = { ...s, options: [{ id: "reasoningEffort", value: "high" }] };
    const runs = [{ status: "running", modelSelection: running }];
    return [window.archived, send({ phase: "running" }) === s,
      send({ mode: "steer", runs }) === running, send({ runs }) === running];
  });
  assert.deepEqual(result, ["synthetic", true, true, true]);
  console.log("compiled steer, late active run and archive handlers ok");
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
