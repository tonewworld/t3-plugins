import { read, subscribe, write } from "./preferences.js";

const entries = [
  ["mic", "隐藏语音输入", "关闭聊天输入框的麦克风按钮和听写快捷键。"],
  ["hint", "简短输入提示", "空白时显示“说些什么”，优先显示模型建议。"],
  ["usage", "精简用量入口", "隐藏拉取请求、议题和年度回顾入口。用量页在原生周额度卡上显示订阅名和重置时间。"],
  ["archive", "搞定即归档", "单个会话点搞定时直接归档，隐藏已搞定分组。批量操作保持原样。"],
  ["panels", "精简会话工具栏", "隐藏会话详情和底部终端按钮，保留终端快捷键。"],
  ["workspace", "v3cork 验收工作区", "点击会话右上角的木塞打开代码侧栏，支持文件与全文搜索、左右差异和划选引用。"],
  ["pinpoint", "Lua Pinpoint", "在工作区 Lua 源码中用 ⌘ Enter 或 ⌘ 单击查定义或引用。"],
  ["history", "本地变更与提交历史", "用提交树浏览分支和左右差异，右键提交执行操作。"],
  ["vscodeLinks", "用 VS Code 打开代码链接", "单击对话中的本机代码链接，在 VS Code 中定位到对应行。无法打开时使用 T3 预览。"],
  ["threadSlots", "会话插槽", "拖动时显示空槽，放到已有会话上可交换位置。按筛选在本机保存，关闭原有会话置顶。"],
];

const enabled = key => key === "vscodeLinks" ? read("enable:" + key) === "1" : read("enable:" + key) !== "0";
// A single snapshot for all chunks, including routes that load later.
export const flags = Object.freeze(Object.fromEntries(entries.map(([key]) => [key, enabled(key)])));

export function PluginSettings({ react: R, row, toggle }) {
  const h = R.createElement;
  const snapshot = () => entries.map(([key]) => enabled(key) ? "1" : "0").join("");
  const values = R.useSyncExternalStore(subscribe, snapshot);
  const changed = entries.some(([key], i) => flags[key] !== (values[i] === "1"));
  return h(R.Fragment, null,
    ...entries.map(([key, title, description], i) => h(row, {
      key, title, description, devicePreference: true,
      control: h(toggle, {
        checked: values[i] === "1", "aria-label": title,
        onCheckedChange: next => write("enable:" + key, next ? "1" : "0"),
      }),
    })),
    changed && h(row, {
      title: "设置已保存", description: "保存草稿后重新加载本窗口，应用更改。",
      control: h("button", {
        className: "rounded-md border px-3 py-1 text-sm hover:bg-accent",
        type: "button", onClick: () => location.reload(),
      }, "重新加载"),
    })
  );
}
