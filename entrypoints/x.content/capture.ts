// "Copy page structure": an outline of the page as it is in your own browser
// (tags, testids, roles, labels, a few words of text), so rules can be written
// against X's real signed-in DOM. It reads; it never clicks or types. (A dev build can also post it to
// the maintainer's receiver, scripts/receiver.ts; a release build has no such entry.)
// Text is cut to a few words, image sources and long ids are dropped.
//
// "Report a problem" (mode 'report') is the same outline for someone who is
// not the developer: every piece of text, every name, handle, label and
// link target is replaced by its length or a placeholder before anything
// is copied, so the report describes how the page is built and nothing
// about who or what is on it. It is copied to the clipboard (or saved as a file if the clipboard is
// refused) and goes nowhere until you paste it.

type Ctx = { app: string | null; route: string; settings: unknown };

// The page, as the issue form names it (index.ts routeOf gives the route).
const PAGE: Record<string, string> = {
  home: 'home', status: 'a post', profile: 'a profile', explore: 'explore or search', notifications: 'notifications',
  chat: 'chat', bookmarks: 'bookmarks', settings: 'settings', grok: 'grok', media: 'the photo or video viewer', modal: 'a dialog',
};

/** GitHub's "something looks wrong" form for this page, with the page, version and browser filled in. The outline
 * itself goes on the clipboard: it is too long for a link (GitHub's are cut at about 8 KB). */
export function issueUrl(ctx: Ctx, kind: 'page' | 'popup'): string {
  let home = 'https://github.com/os6/x-minimal';
  let version = '?';
  try {
    const m = browser.runtime.getManifest();
    if (m.homepage_url?.startsWith('https://github.com/')) home = m.homepage_url.replace(/\/$/, '');
    version = m.version;
  } catch {
    // the extension was reloaded under this tab
  }
  const page = kind === 'popup' ? 'a menu, hover card or popup' : (PAGE[ctx.route] ?? 'another page');
  const where = `${page} (${ctx.app === 'classic' ? "X's classic app" : ctx.app === 'next' ? "X's new app" : "X's app not detected"})`;
  const browserName = /(Edg|OPR|Chrome)\/(\d+)/.exec(navigator.userAgent);
  const os = /Mac/.test(navigator.platform) ? 'macOS' : /Win/.test(navigator.platform) ? 'Windows' : /Linux/.test(navigator.platform) ? 'Linux' : navigator.platform;
  const q = new URLSearchParams({
    template: 'bug.yml',
    title: `[${page}] `,
    page: where,
    version,
    browser: `${browserName ? `${{ Edg: 'Edge', OPR: 'Opera', Chrome: 'Chrome' }[browserName[1]!]} ${browserName[2]}` : 'unknown'} on ${os}`,
  });
  return `${home}/issues/new?${q}`;
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'LINK', 'META', 'TEMPLATE', 'X-MINIMAL-UI']);
const ROWS = 'LI';
const MAX_ROWS = 8;
const MAX_LINES = 7000;
// A report goes into a GitHub issue, whose whole text is capped at 65,536 characters: the outline keeps under
// 50,000, so the rest of the form fits. Fewer repeated rows and shorter class lists keep it there on most pages.
const REPORT_ROWS = 4;
const REPORT_CHARS = 50_000;

let redact = false;

export async function capture(ctx: Ctx, mode: 'copy' | 'send' | 'report' = 'copy'): Promise<string> {
  redact = mode === 'report';
  const lines: string[] = [];
  const h = document.documentElement;
  if (redact) {
    let version = '?';
    try {
      version = browser.runtime.getManifest().version;
    } catch {
      // the extension was reloaded under this tab
    }
    const ua = /(Edg|OPR|Chrome)\/[\d.]+/.exec(navigator.userAgent)?.[0] ?? 'browser';
    lines.push(`x-minimal report · v${version} · ${ua} · ${navigator.platform} · names, text and links removed`, `settings ${JSON.stringify(ctx.settings)}`);
  }
  lines.push(
    `x-minimal capture · ${redact ? safePath(location.pathname) : location.pathname.replace(/\d{6,}/g, '#')} · app=${ctx.app} route=${ctx.route} · ${innerWidth}x${innerHeight}`,
    `html ${attrs(h)}`,
    `body bg=${getComputedStyle(document.body).backgroundColor}`,
    '',
  );

  const layers: [string, Element | null] = ['layers', document.getElementById('layers')];
  const roots: [string, Element | null][] = [
    // In a report the layers (menus, hover cards, dialogs) come first: if the outline is cut, they survive.
    ...(redact ? [layers] : []),
    ['nav', document.querySelector('header[role="banner"], [data-rx-navcol]')],
    ['main', document.querySelector('main')],
    ['aside', document.querySelector('[data-testid="sidebarColumn"], main ~ aside')],
    ...(redact ? [] : [layers]),
  ];
  for (const [name, el] of roots) {
    if (!el) continue;
    lines.push(`── ${name} ──`);
    walk(el, 0, lines);
    lines.push('');
  }
  let text = lines.slice(0, MAX_LINES).join('\n') + (lines.length > MAX_LINES ? `\n… cut at ${MAX_LINES} lines` : '');
  if (redact && text.length > REPORT_CHARS) text = text.slice(0, text.lastIndexOf('\n', REPORT_CHARS)) + `\n… cut at ${REPORT_CHARS} characters, to fit a GitHub issue`;

  const kbs = Math.round(text.length / 1024);
  if (mode === 'send') {
    // Through the background worker: an https page may not call an http receiver.
    const name = `${ctx.app ?? 'x'}-${ctx.route || 'page'}`;
    let res: { ok: boolean; error?: string } | undefined;
    try {
      res = (await browser.runtime.sendMessage({ type: 'rx:send', name, text })) as { ok: boolean; error?: string };
    } catch (e) {
      // The extension was reloaded or updated under this tab.
      if (/context invalidated/i.test(String(e))) return 'x–minimal was updated: reload this tab (⌘r), then send again';
      throw e;
    }
    return res?.ok ? `sent ${kbs} KB to the receiver as ${name}` : `send failed (${res?.error ?? 'no answer'}). is the receiver running?`;
  }
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.documentElement.append(ta);
    ta.select();
    copied = document.execCommand('copy');
    ta.remove();
  }
  if (!copied) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = `x-minimal-capture-${ctx.route || 'page'}.txt`;
    a.click();
  }
  const kb = Math.round(text.length / 1024);
  if (redact) return copied ? `copied a ${kb} KB report with names and text left out. paste it into your bug report` : `saved a ${kb} KB report as a file, with names and text left out`;
  return copied ? `copied ${kb} KB of page structure` : `saved ${kb} KB as a file`;
}

function walk(el: Element, depth: number, out: string[]) {
  if (out.length > MAX_LINES || SKIP.has(el.tagName)) return;
  // Fold chains of plain wrappers into one line: div › div › div.
  const chain: string[] = [];
  let cur = el;
  while (isPlain(cur) && cur.children.length === 1 && !ownText(cur)) {
    chain.push(tag(cur));
    cur = cur.children[0]!;
  }
  const pad = '  '.repeat(depth);
  const tx = ownText(cur);
  out.push(`${pad}${chain.length ? chain.join(' › ') + ' › ' : ''}${tag(cur)}${attrs(cur) ? ' ' + attrs(cur) : ''}${tx ? ` "${tx}"` : ''}`);

  const name = cur.tagName.toLowerCase();
  if (name === 'svg' || name === 'img' || name === 'video' || name === 'canvas') return;

  // X Chat (the chat page, the share dialog) lives in a shadow root: its
  // outline is included too, or nothing inside chat could ever be described.
  if (cur.shadowRoot) {
    out.push(`${pad}  #shadow-root`);
    let srows = 0;
    for (const c of cur.shadowRoot.children) if (!SKIP.has(c.tagName) && ++srows <= 40) walk(c, depth + 2, out);
  }

  // In a chat thread the newest messages are the ones being asked about: the last twelve are kept.
  const msgs = [...cur.children].filter((c) => c.hasAttribute('data-dm-item-key') || !!c.querySelector(':scope > [data-dm-item-key]'));
  if (msgs.length > 12) {
    out.push(`${pad}  … ${msgs.length - 12} earlier messages`);
    for (const c of [...cur.children]) if (!msgs.includes(c) || msgs.indexOf(c) >= msgs.length - 12) walk(c, depth + 1, out);
    return;
  }
  let rows = 0;
  let skipped = 0;
  for (const c of cur.children) {
    const isRow = c.tagName === ROWS || c.getAttribute('data-testid') === 'cellInnerDiv' || !!c.querySelector(':scope > [data-inbox-row]');
    if (isRow && ++rows > (redact ? REPORT_ROWS : MAX_ROWS)) {
      skipped++;
      continue;
    }
    walk(c, depth + 1, out);
  }
  if (skipped) out.push(`${pad}  … ${skipped} more rows`);
}

function tag(el: Element) {
  const t = el.tagName.toLowerCase();
  const cls = typeof el.className === 'string' ? el.className.trim() : '';
  if (!cls) return t;
  const parts = cls.split(/\s+/);
  // Classic's atomic r-* classes say little; keep a few. Tailwind's say a lot.
  const keep = parts[0]?.startsWith('css-') ? parts.slice(0, redact ? 3 : 6) : parts.slice(0, redact ? 8 : 14);
  return `${t}.${keep.join('.')}${parts.length > keep.length ? '…' : ''}`;
}

function attrs(el: Element) {
  const out: string[] = [];
  for (const a of el.attributes) {
    const n = a.name;
    if (n === 'class' || n === 'style' || n === 'src' || n === 'srcset' || n === 'd' || n === 'viewBox' || n === 'xmlns') continue;
    if (!(n === 'id' || n === 'role' || n === 'href' || n === 'type' || n === 'dir' || n === 'tabindex' || n === 'alt' || n.startsWith('data-') || n.startsWith('aria-'))) continue;
    let v = a.value.replace(/\s+/g, ' ');
    if (redact) {
      out.push(v === '' ? n : `${n}=${JSON.stringify(safeValue(n, v))}`);
      continue;
    }
    if (n === 'href') v = v.replace(/^https?:\/\/(x|twitter)\.com/, '').replace(/\d{6,}/g, '#').replace(/\?.*/, '?…');
    if (n === 'id' && /^(_R_|base-ui|id__)/.test(v)) v = '…';
    if (v.length > 48) v = v.slice(0, 48) + '…';
    out.push(v === '' ? n : `${n}=${JSON.stringify(v)}`);
  }
  return out.join(' ');
}

function isPlain(el: Element) {
  if (el.tagName !== 'DIV' && el.tagName !== 'SPAN') return false;
  for (const a of el.attributes) if (a.name !== 'class' && a.name !== 'style' && a.name !== 'dir') return false;
  return true;
}

function ownText(el: Element) {
  let t = '';
  for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) t += n.textContent ?? '';
  t = t.replace(/\s+/g, ' ').trim();
  if (redact) return t ? `‹${t.length}›` : '';
  return t.length > 40 ? t.slice(0, 40) + '…' : t;
}

// ── Redaction, for reports from people who are not the developer ──
// Attribute values that say how the page is built and cannot name anyone.
const SAFE = /^(role|type|dir|tabindex|data-slot|data-state|data-theme|data-index|data-side|data-icon|data-active|data-selected|data-send-status|aria-(selected|expanded|hidden|haspopup|disabled|checked|modal|level|live|orientation|current|atomic|relevant))$/;
// X's own pages: a first path segment that is not one of these is somebody's handle.
const SYSTEM = new Set(['home', 'explore', 'search', 'notifications', 'messages', 'i', 'settings', 'compose', 'jobs', 'tos', 'privacy', 'hashtag', 'intent', 'login', 'logout', 'follower_requests']);
const SAFE_RX = new Set(['data-rx-app', 'data-rx-route', 'data-rx-scroll', 'data-rx-state', 'data-rx-run', 'data-rx-group', 'data-rx-kind', 'data-rx-hide', 'data-rx-jf', 'data-rx-phrow', 'data-rx-nudged', 'data-rx-layer', 'data-rx-sys', 'data-rx-system', 'data-rx-face', 'data-rx-density', 'data-rx-badges', 'data-rx-links', 'data-rx-hometabs', 'data-rx-grok', 'data-rx-counts', 'data-rx-lang', 'data-rx-chat', 'data-rx-banner', 'data-rx-avatars', 'data-rx-ground']);
const ids = (v: string) => v.replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/gi, '#').replace(/\d{5,}/g, '#');

function safePath(path: string) {
  const [, first = '', ...rest] = path.split('/');
  if (!first) return '/';
  if (first === 'hashtag') return '/hashtag/‹tag›';
  if (first === 'search') return '/search';
  // After a handle, only X's own sub-pages are kept (status/#, followers, photo/1 …): a list's or a community's name is not.
  // Under X's own pages, plain lowercase words and digit runs are kept; an id with letters in it (a Space, a Grok
  // share link) is not.
  const tail = rest.map((seg) => (/^(status|photo|video|followers|following|verified_followers|followers_you_follow|with_replies|media|likes|highlights|articles|lists|quotes|retweets|analytics|media_tags|about|members|\d+|#)$/.test(ids(seg)) || (SYSTEM.has(first) && /^([a-z_]+|#)$/.test(ids(seg))) ? ids(seg) : '‹…›'));
  return '/' + [SYSTEM.has(first) ? first : '‹user›', ...tail].join('/');
}

function safeValue(name: string, v: string) {
  if (SAFE.test(name)) return v.length > 48 ? v.slice(0, 48) + '…' : v;
  if (name === 'href') {
    if (/^https?:\/\/(x|twitter)\.com/.test(v) || v.startsWith('/')) return safePath(v.replace(/^https?:\/\/(x|twitter)\.com/, '').replace(/[?#].*/, ''));
    return '‹external link›';
  }
  // Test ids are X's own names, except where a handle or an id is appended.
  if (name === 'data-testid') return ids(v.replace(/^(UserAvatar-Container-).*/, '$1‹user›')).replace(/[A-Za-z]*\d[A-Za-z0-9]*|[A-Za-z]+\d+[A-Za-z0-9]*/g, (m) => (/^\d+$/.test(m) ? m : '‹…›'));
  // Our own marks: a value is kept only for marks that hold one of a few fixed words (a setting, a route, why
  // something is hidden), and only when it is such a word. Every other mark (a post's link, a handle, a sender,
  // a time, a link's domain, a count line, and any mark added later) is replaced by its length.
  if (name === 'data-rx-alias') return '…';
  if (SAFE_RX.has(name) && /^[a-z0-9 _-]{0,32}$/i.test(v) && !/\d{5}/.test(v)) return v;
  return `‹${v.length}›`;
}
