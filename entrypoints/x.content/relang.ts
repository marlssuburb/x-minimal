// The language setting, carried onto a few of X's own words: post times,
// home's tabs, "reposted" and "show more". Only when the setting differs from
// X's interface language; everything else X writes stays as X wrote it.
//
// Text nodes are rewritten in place. React sets a text node's value outright
// when it updates it ("3m" → "4m"), so a rewritten node just takes X's new
// value and is rewritten again; the original is kept to put back.

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mon = (m: string) => MON[Number(m) - 1] ?? m;
const num = (m: string) => String(MON.indexOf(m) + 1);
const h12 = (h: string, m: string) => {
  const n = Number(h);
  return `${n % 12 || 12}:${m} ${n < 12 ? 'AM' : 'PM'}`;
};
const h24 = (h: string, m: string, ap: string) => {
  const n = Number(h) % 12 + (/pm/i.test(ap) ? 12 : 0);
  return `${String(n).padStart(2, '0')}:${m}`;
};

type Rule = [RegExp, (...m: string[]) => string];
const TIME_EN: Rule[] = [
  [/^(\d+)\s*秒$/, (_, n) => `${n}s`],
  [/^(\d+)\s*分钟$/, (_, n) => `${n}m`],
  [/^(\d+)\s*小时$/, (_, n) => `${n}h`],
  [/^(\d{1,2})月(\d{1,2})日$/, (_, m, d) => `${mon(m)} ${d}`],
  [/^(\d{4})年(\d{1,2})月(\d{1,2})日$/, (_, y, m, d) => `${mon(m)} ${d}, ${y}`],
  [/^(?:上午|下午)?(\d{1,2}):(\d{2})\s*·\s*(\d{4})年(\d{1,2})月(\d{1,2})日$/, (s, h, mi, y, m, d) => {
    const hh = /下午/.test(s) && Number(h) < 12 ? String(Number(h) + 12) : h;
    return `${h12(hh, mi)} · ${mon(m)} ${d}, ${y}`;
  }],
];
const TIME_ZH: Rule[] = [
  [/^(\d+)s$/, (_, n) => `${n}秒`],
  [/^(\d+)m$/, (_, n) => `${n}分钟`],
  [/^(\d+)h$/, (_, n) => `${n}小时`],
  [/^([A-Z][a-z]{2}) (\d{1,2})$/, (_, m, d) => (MON.includes(m) ? `${num(m)}月${d}日` : `${m} ${d}`)],
  [/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/, (_, m, d, y) => (MON.includes(m) ? `${y}年${num(m)}月${d}日` : `${m} ${d}, ${y}`)],
  [/^(\d{1,2}):(\d{2}) ([AP]M)\s*·\s*([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/, (_, h, mi, ap, m, d, y) => `${h24(h, mi, ap)} · ${y}年${num(m)}月${d}日`],
];
const WORDS_EN: Record<string, string> = { 为你推荐: 'For you', 正在关注: 'Following', 已转帖: 'reposted', 显示更多: 'Show more' };
// Words X uses on its controls, each only where it is that control (see convert).
const CTRL_EN: Record<string, string> = { 浏览: 'Views', 发帖: 'Post', 回复: 'Reply', 相关: 'Relevant', 最新: 'Recent', 关注: 'Follow', 已关注: 'Following', 查看引用: 'View quotes' };
const CTRL_ZH: Record<string, string> = Object.fromEntries(Object.entries(CTRL_EN).map(([zh, en]) => [en, zh]));
// The reply and post boxes' placeholders (an attribute, not text).
const PH_EN: Record<string, string> = { 发布你的回复: 'Post your reply', '有什么新鲜事？': 'What’s happening?' };
const PH_ZH: Record<string, string> = Object.fromEntries(Object.entries(PH_EN).map(([zh, en]) => [en, zh]));
const WORDS_ZH: Record<string, string> = Object.fromEntries(Object.entries(WORDS_EN).map(([zh, en]) => [en, zh]));

type Mark = { orig: string; mine: string };
const MARK = new WeakMap<Text, Mark>();
const DONE = new Set<Text>();
let want: 'zh' | 'en' | null = null;
let pick = 'auto';
let mo: MutationObserver | null = null;
let queued = false;

function xIsZh() {
  const h = document.documentElement;
  return /^zh/i.test(h.getAttribute('data-app-language') ?? h.lang ?? '');
}

function convert(t: Text, to: 'zh' | 'en'): string | null {
  const v = t.nodeValue?.trim();
  if (!v) return null;
  const p = t.parentElement;
  if (!p) return null;
  if (p.closest('a[href*="/status/"], time')) {
    for (const [re, f] of to === 'en' ? TIME_EN : TIME_ZH) {
      const m = v.match(re);
      if (m) return f(...m);
    }
  }
  const w = (to === 'en' ? WORDS_EN : WORDS_ZH)[v];
  if (w && (p.closest('[role="tab"]') || (v !== '为你推荐' && v !== '正在关注' && v !== 'For you' && v !== 'Following' && p.closest('article')))) {
    // "reposted" keeps the space before it that X's text has.
    return t.nodeValue!.replace(v, w);
  }
  // Buttons and the post page's header and date line.
  const cw = (to === 'en' ? CTRL_EN : CTRL_ZH)[v];
  if (cw) {
    const [en] = to === 'en' ? [cw] : [v];
    const ok = en === 'View quotes' ? !p.closest('[data-testid="tweetText"], .whitespace-pre-wrap') : en === 'Views' ? !!p.closest('a[href$="/analytics"]') : en === 'Post' ? !p.closest('article') : !!p.closest('button');
    if (ok) return t.nodeValue!.replace(v, cw);
  }
  // "Labrin 已转帖" is one text node: the name stays, the word changes.
  if (p.closest('article')) {
    if (to === 'en' && / 已转帖$/.test(v)) return t.nodeValue!.replace(/ 已转帖(\s*)$/, ' reposted$1');
    if (to === 'zh' && / reposted$/.test(v)) return t.nodeValue!.replace(/ reposted(\s*)$/, ' 已转帖$1');
  }
  return null;
}

function pass(root: ParentNode) {
  if (!want) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const mark = MARK.get(n);
    if (mark && n.nodeValue === mark.mine) continue;
    const out = convert(n, want);
    if (out == null || out === n.nodeValue) continue;
    MARK.set(n, { orig: n.nodeValue!, mine: out });
    DONE.add(n);
    n.nodeValue = out;
  }
}

function placeholders(root: ParentNode, to: 'zh' | 'en') {
  for (const el of root.querySelectorAll<HTMLElement>('textarea[placeholder], input[placeholder]')) {
    const now = el.getAttribute('placeholder')!;
    const w = (to === 'en' ? PH_EN : PH_ZH)[now];
    if (!w) continue;
    el.setAttribute('data-rx-ph', now);
    el.setAttribute('placeholder', w);
  }
}

function restore() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-rx-ph]')) {
    el.setAttribute('placeholder', el.getAttribute('data-rx-ph')!);
    el.removeAttribute('data-rx-ph');
  }
  for (const n of DONE) {
    const mark = MARK.get(n);
    if (mark && n.isConnected && n.nodeValue === mark.mine) n.nodeValue = mark.orig;
    MARK.delete(n);
  }
  DONE.clear();
}

function prune() {
  for (const n of DONE) if (!n.isConnected) DONE.delete(n);
}

function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    // X's own language can arrive after the setting does: settled here.
    const next = (pick === 'zh' || pick === 'en') && (pick === 'zh') !== xIsZh() ? pick : null;
    if (next !== want) {
      restore();
      want = next;
    }
    const main = document.querySelector('main');
    if (main && want) {
      pass(main);
      placeholders(main, want);
    }
    if (DONE.size > 2000) prune();
  });
}

/** Called whenever settings are applied. */
export function relang(next: string) {
  pick = next;
  const on = pick === 'zh' || pick === 'en';
  if (on && !mo && document.body) {
    mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  if (!on && mo) {
    mo.disconnect();
    mo = null;
  }
  schedule();
}
