// Inspect only this turn's prose. A request for speed and a request for
// persistence can coexist, but neither comes from the complexity score.
const mention = /快速(?:模式)?|(?:持久|持续)模式|\b(?:fast|persistent)\b(?:\s*(?:模式|mode\b))?/gi;
const disable = /(?:不要|不用|不使用|不开|不启用|不想|不需要|别|关闭|关掉|禁用|取消|停用|退出|无需)(?:再|给我|使用|用|开|启用|开启|切换到|切到|这个|一下|\s)*$|\b(?:do not|don't|never|no|without|disable|turn off|stop)(?:\s+(?:use|using|enable|the))?\s*$/i;
const enable = /(?:用|打开|开启|启用|开|切换[到为]?|切到|换成|改成|改为|选择|走|进入|来个)(?:一下|上|个|这个|\s)*$|\b(?:use|enable|activate|turn on|switch to|in)(?:\s+the)?\s*$/i;
const discussion = /怎么|如何|怎样|是否|为什么|为何|什么是|介绍|解释|讨论|提到|识别|支持|比较|区别|比如|例如|如果|用户|关键词|判断逻辑|\b(?:what|why|how|explain|compare|support|detect|example|if)\b/i;
const aboutMode = /^(?:是什么|什么意思|有啥|有什么|怎么|区别|的|吗|呢|也是|之类|排序|查找算法|启动项|\b(?:means?|vs\.?|versus|or)\b)/i;
const quickTask = /^(?:地|点|一点)?(?:帮|给|看|查|读|说|讲|过|做|改|写|跑|回答|回复|处理|修复|分析|总结|翻译|解释|排查|检查|评估|搞定|完成|实现|解决|验证|review)/i;
const prefix = /^(?:请|这次|本次|这轮|这条|直接|麻烦|麻烦你|请你|帮我|please)?$/i;

export function modeRequest(text) {
  const result = {};
  const prose = text.slice(0, 4096).replace(/^[ \t]*>.*$/gm, "").replace(
    /```[\s\S]*?(?:```|$)|`[^`\n]*(?:`|$)|“[^”\n]*”|「[^」\n]*」|"[^"\n]*"/g, " ",
  );
  for (const part of prose.split(/[，,。！？!?；;\n]/)) {
    const clause = part.trim();
    if (/有什么区别|有何区别|哪个好|有什么不同|有什么用|\b(?:vs|versus)\b/i.test(clause)) continue;
    let previous;
    for (const match of clause.matchAll(mention)) {
      const token = match[0].toLowerCase();
      const before = clause.slice(0, match.index).trimEnd();
      const after = clause.slice(match.index + token.length).trim();
      if (discussion.test(before) || aboutMode.test(after)) continue;
      const mode = /persistent|持久|持续/.test(token) ? "persistent" : "fast";
      const joined = previous && /^(?:和|与|加|\+|and)$/i.test(before.slice(previous.end).trim());
      if (disable.test(before) || /^(?:关掉|关闭|不要用|不用|off\b)/i.test(after)) {
        result[mode] = false;
      } else if (joined) {
        result[mode] = previous.value;
      } else if (enable.test(before) || (token === "快速" && quickTask.test(after)) ||
          (prefix.test(before) && (!after || /模式|mode/.test(token) || /^(?:please|on)\b/i.test(after)))) {
        result[mode] = true;
      } else continue;
      previous = { end: match.index + token.length, value: result[mode] };
    }
  }
  return result;
}
