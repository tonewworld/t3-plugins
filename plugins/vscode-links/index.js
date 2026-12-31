import { flags } from "../options.js";

// Use the parsed file name, never the link label or raw Markdown URL.
const extensions = new Set(`
  lua luau cs csx asmdef asmref shader cginc compute hlsl glsl vert frag wgsl
  c cc cpp cxx h hh hpp hxx m mm swift java kt kts scala dart go rs zig
  js jsx mjs cjs ts tsx mts cts vue svelte astro html htm css scss sass less
  py pyi pyw rb php pl r jl ex exs erl fs fsx hs clj gd sql proto graphql gql
  sh bash zsh fish bat cmd ps1 cmake gradle groovy
  json jsonc json5 yaml yml toml ini cfg conf xml plist csproj
`.trim().split(/\s+/));

function isCode(name) {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  return (dot >= 0 && extensions.has(lower.slice(dot + 1))) ||
    /^(?:makefile|dockerfile|gemfile|cmakelists\.txt)$/.test(lower) ||
    lower.endsWith(".lua.txt");
}

// T3 already handled modifier clicks and context menus. Keep the original
// preview callback for everything except an eligible local editor launch.
export async function openCodeOrPreview({
  file, isDirectory, isMedia, isLocal, canUseShell, editors, environmentId,
  resolveHostPath, canOperate, openInEditor, interrupted, preview, enabled = flags.vscodeLinks,
}) {
  if (!enabled || isDirectory || isMedia || !isLocal || !canUseShell ||
      !editors.includes("vscode") || !isCode(file.basename)) return preview();

  try {
    const { absolutePath } = await resolveHostPath();
    if (/^\/(?!\/)/.test(absolutePath) && canOperate(environmentId)) {
      const { line, column } = file;
      const result = await openInEditor({
        environmentId,
        input: { editor: "vscode", cwd: absolutePath, position: { line, column } },
      });
      if (result._tag === "Success" || interrupted(result)) return;
    }
  } catch {
    // A failed lookup or a removed editor must not leave a dead link.
  }
  return preview();
}
