<p align="center"><img src="docs/media/v3cork.png" alt="" width="80"></p>
<h1 align="center">v3cork</h1>
<p align="center"><strong>A T3 Code plugin for following calls, comparing changes side by side, and quoting code in chat.</strong><br>
When you mostly review AI edits, you can leave VS Code and Fork closed.</p>
<p align="center">
  <a href="README.md">简体中文</a> · English · <a href="#install">Install</a> · <a href="docs/DEMOS.md">Demos</a> · <a href="docs/BENCHMARKS.md#english">Benchmarks</a> · <a href="#shortcuts">Shortcuts</a> · <a href="#what-leaves-your-machine">Privacy</a> · <a href="CHANGELOG.md">v0.10.1</a>
</p>

[![With T3 Code already open, VS Code with EmmyLua and Fork added 1,865 MiB. The v3cork workspace added 182 MiB. The difference was 1.64 GiB.](docs/media/memory-en.svg)](docs/BENCHMARKS.md#english)

**Reviewing code used 1.64 GiB less memory in this test, a 90% reduction in extra overhead.** Finding a cross-file reference took 55 ms with a warmed EmmyLua index. v3cork took 1.59 s with the model and 2.45 ms on a cache hit.

[Three-run benchmark](docs/BENCHMARKS.md#english) · 10,000 synthetic Lua files · M2 / 8 GB · T3 base and model services excluded

[![A complete T3 Code window. Move the active thread, inspect a Lua call and a split diff, then quote a line into the same draft.](docs/media/overview.gif)](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/overview.mp4)

<p align="center">
  <a href="https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/overview.mp4"><strong>Watch or download the 25-second tour</strong></a> · English and Chinese captions · Silent · Fictional project
</p>

## When to use v3cork

| Workflow | What to expect |
| --- | --- |
| Review a change | Organize threads on the left, inspect code and Git on the right, and quote a selection with its path and lines into the draft. Read history without switching branches. |
| Navigate occasionally | No resident Lua language server. A cross-file definition resolved from `require` took 214 ms on the first request and 1.7 ms on repeat. Local variables resolve in the editor. |
| Search a checkout | The first exact filename query took 17 ms. A first full-text query with two hits took 92 ms. Both run locally. |
| Refactor, complete, debug, or resolve conflicts | Keep dedicated tools for these tasks. The first definition lookup took 29 ms in warmed EmmyLua. Model filtering can miss dynamic calls, so cross-check before refactoring. |

Timings end when the query API returns. The comparison excludes the common T3 base and applies to this workload. See [the measurements and scripts](docs/BENCHMARKS.md#english) and [what leaves your machine](#what-leaves-your-machine).

## From a question to a line of code

“Now that a flight takes 12 laps, does the badge play again on lap 13?” Search for `renderProgress`, jump to its definition, and check the last commit. Select `laps >= TARGET` and quote it. The file and line number appear in your T3 draft, ready for your follow-up.

| In T3 Code | Inline demo | Full video |
| --- | --- | --- |
| Move and swap thread cards, fill gaps, archive a thread, view limits and change settings | [Sidebar and preferences](docs/DEMOS.md#personalize) | [31s MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/personalize.mp4) |
| Open files by name, preview search hits, quote a selection and comment a line | [Search and edit](docs/DEMOS.md#search-and-edit) | [30s MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/search-and-edit.mp4) |
| Navigate definitions and calls, read cached docs and preview project rules | [Lua Pinpoint](docs/DEMOS.md#lua-pinpoint) | [31s MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/lua-pinpoint.mp4) |
| Review local edits, trace a merge, switch parents and pin a comparison | [Changes and history](docs/DEMOS.md#review-changes) | [28s MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/review-changes.mp4) |
| Check sync direction, create and switch branches, cherry-pick, revert, drop and reset | [Git actions](docs/DEMOS.md#git-actions) | [60s MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/git-actions.mp4) |

The recordings use T3 components with scripted conversations and temporary repositories. The surrounding desktop shell and host data are simulated. Pauses are edited. Git writes target a disposable local remote.

## Install

Upgrading from the previous repository name? Use a fresh clone to avoid mixing old and rewritten commit histories. The installer retains the existing settings and workspace registration.

**This release supports T3 Code (Beta) 0.1.18 on Apple Silicon Macs.** This third-party custom frontend runs with the privileges of your T3 client. Review the source and save drafts before switching. The installer verifies and copies the installed frontend. The signed application and updater stay intact.

```sh
git clone https://github.com/tonewworld/v3cork.git
cd v3cork
python3 -B t3plugins.py status
```

**Chat plugins only** require Python 3.9+. On a new installation, run `python3 -B t3plugins.py install`. This includes thread slots, per-thread details, a smaller composer, weekly limits, archive on done, and optional VS Code links.

**To add code review**, install Node.js 22+, Git and ripgrep (`rg`). In a local T3 conversation, ask the assistant to call `t3_environment_read` for the local `environmentId`. Replace both values below with that ID and the exact root opened as the T3 project.

```sh
T3_ENVIRONMENT_ID='your-local-environment-id'
PROJECT_ROOT="$HOME/Projects/Orbit"
python3 -B t3plugins.py install --environment-id "$T3_ENVIRONMENT_ID" \
  --workspace "$PROJECT_ROOT"
python3 -B t3plugins.py check
```

- In a running desktop, select the printed directory under **View → Use Custom Frontend** and confirm. Otherwise the next launch picks up the change. Open a registered project and click the cork icon in the top right.
- Repeat `--workspace` to register more roots. Running `install` with no options later reuses the existing registration. Unregistered projects keep the native file panel.
- Use **Settings → Appearance** to adjust each plugin. Reload the window when prompted. Code links stay in T3 by default unless you already enabled VS Code links.
- `python3 -B t3plugins.py restore` restores the previous frontend selection and removes the workspace listener. **View → Restore Bundled Frontend** is the desktop recovery option. See the [setup guide in Chinese](docs/SETUP.md) for details.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| <kbd>⌥ ↑</kbd> / <kbd>⌥ ↓</kbd> | Move a focused thread between slots. Press Esc to cancel a drag |
| <kbd>⌘ P</kbd> | Open a file by name or partial path. Source files and frequently opened files rank higher |
| <kbd>⌘ ⇧ F</kbd> | Search the workspace. Click or use ↑ ↓ to preview, double-click or press Enter to open |
| <kbd>⌘ F</kbd> | Find text in a file or a split diff |
| <kbd>⌘ Enter</kbd> / <kbd>⌘ click</kbd> | In working Lua files, jump from a use to its definition or from a declaration to references |
| <kbd>⌘ /</kbd> | Toggle line comments. Confirm before editing a read-only file |
| <kbd>⇧ F10</kbd> | Open the selected commit’s menu, also available by right-click |
| <kbd>⌘ ⇧ B</kbd> | Toggle thread details unless fully hidden |
| <kbd>Esc</kbd> | Dismiss search, a reference list or an unconfirmed dialog |

## What leaves your machine

Search, diff browsing, cached hover and rule previews run locally. Lua Pinpoint handles clear local bindings first. For ambiguous lookups, the selected provider may receive source excerpts, candidate details and matching rules. Check your project’s data policy before using a provider. Quotes stay in the draft until you send them.

Choose Magpie, Codex CLI, DeepSeek or an OpenAI-compatible endpoint in the Pinpoint settings. Preview a rule against the selected symbol before saving. At most two matching rules enter a query.

```json
[
  {
    "name": "Progress panel",
    "symbols": ["renderProgress"],
    "prompt": "Flight.panel holds an OrbitPanel instance."
  }
]
```

Branch browsing leaves the working tree in place. Pull is fast-forward only. Push requires an explicit target. Drop and Reset rewrite the active local branch and require a clean working tree. A local backup branch is created before moving the branch. Resolve conflicts externally. Historical snapshots support quoting. Lua navigation is limited to working files.

## Performance in 0.10.0

In a temporary checkout, three notifications without file changes rebuilt the diff three times on 0.9.0 and zero times on 0.10.0. With 1,600 matches, the result list contained 211 DOM elements, down from 6,405. See [measurements and reproduction steps](docs/VALIDATION.md) for the workload and memory limits.

[Design](docs/DESIGN.md) · [Implementation](docs/ENGINEERING.md) · [Privacy](docs/PRIVACY.md) · [Credits and licensing](docs/THIRD_PARTY.md)
