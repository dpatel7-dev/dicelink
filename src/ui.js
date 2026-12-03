'use strict';
// dicelink's screen in the terminal: your Dice PCs, which are on, and the keys to connect, wake or pair.
// Like the rest of the suite: drawn with plain text and colour, light or dark to match pca's look
// (press L in pca), and Ping, DiceLink's little helper, in the corner.

const os = require('os');
const A = require('./ansi');
const Sprite = require('./sprite');
const Look = require('./look');
const Store = require('./store');
const { Link } = require('./link');
const S = require('./seal');
const pkg = require('../package.json');

// Ping, DiceLink's helper: a little die with an antenna (the same picture as in pca)
const PIP = [
  '............oo............', '............oo...b........', '.............s....b.......', '.......WWWWWWWWWWW..b.....', '......WWWWWWWWWWWWW..b....',
  '......WWEEWWWWWEEWW..b....', '......WWEEWWWWWEEWW.b.....', '......WPWWWWmWWWWPW.......', '......WWWWWmmmWWWWW.......', '......WWWWWWWWWWWWW.......',
  '......WWDWWWWWWWDWW.......', '......SWWWWWDWWWWWS.......', '.......SSSSSSSSSSS........', '........FF.....FF.........',
].map((r) => r.slice(5, 23));
const PIP_BLINK = Sprite.edit(PIP, { 5: PIP[4], 6: PIP[4] });
const PIP_SMALL = ['.....o......', '.....s..b...', '..WWWWWW..b.', '..WEWWEW..b.', '..WWmmWW.b..', '..WDWWDW....', '..SSSSSS....', '...F..F.....'];
const INK = { W: '#f4f6fb', S: '#c3cbdd', E: '#1d2433', P: '#ff8fa0', m: '#d4566a', D: '#5a8dee', o: '#ffb347', s: '#8a94a8', b: '#7cc4ff', F: '#5a6478' };
const THEMES = {
  dark: { bg: '#10131b', fg: '#e9edf6', dim: '#8b94a8', line: '#3b4458', accent: '#8fb6ff', accent2: '#ffb347', ok: '#59d499', warn: '#ffc562', bad: '#ff6f7d' },
  light: { bg: '#f6f4ef', fg: '#1d2330', dim: '#5f6878', line: '#b5bdca', accent: '#2f5fc4', accent2: '#b85c00', ok: '#16834a', warn: '#9a6400', bad: '#c0283a' },
};

const ago = (s) => (s == null ? '' : s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 * 2 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago');

class UI {
  constructor() {
    this.c = Store.load();
    this.at = 0;
    this.status = {}; // code -> { on, seen, helpers, wake }
    this.msg = '';
    this.mode = 'list'; // list | pair-code | pair-name | busy
    this.field = '';
    this.pending = null;
    this.link = null;
    this.frame = 0;
  }

  T() { return THEMES[Look.resolved() === 'light' ? 'light' : 'dark']; }
  p(text, fg, more) { return A.paint(text, Object.assign({ fg }, more || {})); }

  start() {
    const out = process.stdout;
    if (!out.isTTY || !process.stdin.isTTY) throw new Error('not a terminal');
    out.write('\x1b[?1049h\x1b[?25l');
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (k) => this.key(k));
    out.on('resize', () => this.draw());
    const bye = () => this.quit();
    process.on('SIGTERM', bye);
    process.on('SIGHUP', bye);
    this.refresh();
    this.timer = setInterval(() => this.refresh(), 6000);
    this.anim = setInterval(() => { this.frame++; if (this.mode === 'busy' || this.frame % 12 === 0) this.draw(); }, 300);
    this.draw();
  }

  quit(code = 0) {
    clearInterval(this.timer); clearInterval(this.anim);
    if (this.link) this.link.close();
    try { process.stdin.setRawMode(false); } catch { /* gone */ }
    process.stdout.write('\x1b[0m\x1b[?25h\x1b[?1049l');
    process.exit(code);
  }

  async refresh() {
    await Promise.all(this.c.pcs.map(async (pc) => {
      try {
        const l = new Link(pc, { hub: Store.hub() });
        this.status[pc.code] = await l.status();
      } catch (e) { this.status[pc.code] = { error: e.message }; }
    }));
    this.draw();
  }

  say(m) { this.msg = m; this.draw(); }

  key(k) {
    if (k === '\x03') return this.quit();
    if (this.mode === 'pair-code' || this.mode === 'pair-name') return this.typing(k);
    if (this.mode === 'busy') {
      if (k === 'd' || k === '\x1b' || k === 'q') { if (this.link) this.link.close(); this.link = null; this.mode = 'list'; this.say('Disconnected.'); }
      return undefined;
    }
    const n = this.c.pcs.length + 1;
    if (k === '\x1b[A' || k === 'k') { this.at = (this.at - 1 + n) % n; return this.draw(); }
    if (k === '\x1b[B' || k === 'j') { this.at = (this.at + 1) % n; return this.draw(); }
    if (k === 'q' || k === '\x1b') return this.quit();
    if (k === 'p' || ((k === '\r' || k === '\n') && this.at === this.c.pcs.length)) { this.mode = 'pair-code'; this.field = ''; return this.say(''); }
    const pc = this.c.pcs[this.at];
    if (!pc) return undefined;
    if (k === '\r' || k === '\n' || k === 'c') return this.connect(pc);
    if (k === 'w') return this.wake(pc);
    if (k === 'r') { this.say('Checking…'); return this.refresh().then(() => this.say('')); }
    if (k === 'x' || k === '\x7f') {
      this.c.pcs.splice(this.at, 1); Store.save(this.c); this.at = Math.max(0, this.at - 1);
      return this.say('Forgot ' + pc.name + '. (Pair again with its code any time.)');
    }
    return undefined;
  }

  typing(k) {
    if (k === '\x1b') { this.mode = 'list'; return this.say(''); }
    if (k === '\x7f' || k === '\b') { this.field = this.field.slice(0, -1); return this.draw(); }
    if (k === '\r' || k === '\n') {
      if (this.mode === 'pair-code') {
        if (!S.parseCode(this.field)) return this.say('That code doesn\'t look right. It starts with DL- (on the PC: DiceLink, Pair a laptop).');
        this.pending = this.field.trim().toUpperCase(); this.mode = 'pair-name'; this.field = ''; return this.say('');
      }
      const name = this.field.trim().slice(0, 40) || 'Dice PC';
      const code = S.formatCode(S.parseCode(this.pending));
      this.c.pcs = this.c.pcs.filter((p) => S.formatCode(S.parseCode(p.code)) !== code);
      this.c.pcs.push({ name, code, added: Date.now() });
      Store.save(this.c);
      this.at = this.c.pcs.length - 1; this.mode = 'list';
      this.say('Paired with ' + name + '. Press Enter to connect.');
      return this.refresh();
    }
    if (k.length >= 1 && !/[\x00-\x1f]/.test(k)) { this.field = (this.field + k).slice(0, 60); this.draw(); }
    return undefined;
  }

  async wake(pc) {
    const link = new Link(pc, { hub: Store.hub() });
    this.mode = 'busy'; this.link = link; this.busy = 'Ringing ' + pc.name + '’s doorbell…';
    link.on('waking', (w) => { this.busy = w.helpers ? 'A Dice device at home heard it and is waking ' + pc.name + '…' : w.waited > 30000 ? 'Nothing at home has answered yet. A Dice device left on at home (with DiceLink’s “Help wake” on) wakes the PC.' : 'Ringing ' + pc.name + '’s doorbell…'; this.draw(); });
    const ok = await link.wake().catch((e) => { this.say(e.message); return false; });
    if (this.link !== link) return false;
    this.mode = 'list'; this.link = null;
    this.say(ok ? pc.name + ' is on.' : pc.name + ' didn’t wake up. Try again, or turn it on by hand.');
    this.refresh();
    return ok;
  }

  async connect(pc) {
    const st = this.status[pc.code] || {};
    if (!st.on) {
      const woke = await this.wake(pc);
      if (!woke) return;
    }
    const link = new Link(pc, { hub: Store.hub(), quality: this.c.quality, others: this.c.pcs.filter((p) => p !== pc), prefs: this.c.prefs });
    link.on('prefs', (p) => { this.c.prefs = p; Store.save(this.c); });
    this.link = link; this.mode = 'busy'; this.busy = 'Opening the window…';
    const words = { opening: 'Opening the window…', asking: 'Saying hello to ' + pc.name + '…', waiting: pc.name + ' is asking the person there…', answered: 'Opening a direct line…',
      connected: 'Connected. ' + pc.name + ' is in the window that opened. Press d here to disconnect.', refused: pc.name + ' said no.', failed: 'It didn’t connect.', closed: 'Disconnected.', quiet: pc.name + ' isn’t answering yet…' };
    link.on('state', (s, more) => {
      if (this.link !== link) return;
      this.busy = words[s] || this.busy;
      if (s === 'failed' && more.why) this.busy = 'It didn’t connect: ' + more.why;
      if (s === 'closed') { this.mode = 'list'; this.link = null; this.say('Disconnected from ' + pc.name + '.'); return; }
      this.draw();
    });
    link.on('quality', (q) => { this.c.quality = q; Store.save(this.c); });
    try {
      await link.open();
      if (!link.browser) this.busy = 'Open this in your browser: ' + link.url;
      else this.busy = 'Opening ' + pc.name + ' in ' + link.browser + '…';
      this.draw();
    } catch (e) { this.mode = 'list'; this.link = null; this.say(e.message); }
  }

  draw() {
    const out = process.stdout, cols = out.columns || 80, rows = out.rows || 24, t = this.T();
    A.setPaper({ bg: t.bg, fg: t.fg });
    const W = Math.min(cols - 2, 86);
    const lines = [];
    const pad = (s, w) => s + ' '.repeat(Math.max(0, w - A.width(A.strip(s))));
    const row = (s) => lines.push(this.p('│', t.line) + ' ' + pad(s, W - 3) + this.p('│', t.line));
    const title = ' ' + this.p('dicelink', t.accent, { bold: true }) + ' ' + this.p(pkg.version, t.dim) + ' ';
    lines.push(this.p('╭─', t.line) + title + this.p('─'.repeat(Math.max(0, W - 3 - A.width(A.strip(title)))) + '╮', t.line));
    const pic = Sprite.picture(this.frame % 14 === 13 ? PIP_BLINK : PIP, PIP_SMALL, INK, { bg: t.bg });
    const right = [];
    right.push(this.p('YOUR DICE PCS', t.accent2, { bold: true }));
    if (!this.c.pcs.length) right.push(this.p('None yet. Pair one with its code (on the PC: DiceLink).', t.dim));
    this.c.pcs.forEach((pc, i) => {
      const st = this.status[pc.code], sel = i === this.at && this.mode === 'list';
      const dot = !st ? this.p('○', t.dim) : st.error ? this.p('!', t.bad) : st.on ? this.p('●', t.ok) : this.p('○', t.dim);
      const where = !st ? this.p('checking…', t.dim) : st.error ? this.p(st.error.slice(0, 40), t.bad) : st.on ? this.p('on now', t.ok) : this.p('off or asleep' + (st.seen != null ? ' · on ' + ago(st.seen) : ''), t.dim);
      right.push((sel ? this.p('› ', t.accent2) : '  ') + dot + ' ' + this.p(pc.name.padEnd(18).slice(0, 18), sel ? t.accent : t.fg, { bold: sel }) + ' ' + where);
    });
    const addSel = this.at === this.c.pcs.length && this.mode === 'list';
    right.push((addSel ? this.p('› ', t.accent2) : '  ') + this.p('+ Pair a Dice PC', addSel ? t.accent : t.dim));
    right.push('');
    if (this.mode === 'pair-code') {
      right.push(this.p('The pairing code', t.fg, { bold: true }) + this.p('  (on the PC: DiceLink, Pair a laptop)', t.dim));
      right.push(this.p('› ', t.accent2) + this.field + this.p('█', t.accent2));
    } else if (this.mode === 'pair-name') {
      right.push(this.p('A name for it', t.fg, { bold: true }) + this.p('  (like Living room PC)', t.dim));
      right.push(this.p('› ', t.accent2) + this.field + this.p('█', t.accent2));
    } else if (this.mode === 'busy') {
      const spin = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[this.frame % 10];
      right.push(this.p(spin + ' ', t.warn) + this.busy);
    } else if (this.msg) right.push(this.p(this.msg, t.dim));
    const picW = Math.max(...pic.map((l) => A.width(A.strip(l))));
    const h = Math.max(pic.length, right.length);
    for (let i = 0; i < h; i++) {
      const left = pic[i] || ' '.repeat(picW);
      row(left + '   ' + (right[i] || ''));
    }
    row('');
    const keys = this.mode === 'busy' ? 'd disconnect · ctrl+c quit' : this.mode.startsWith('pair') ? 'enter next · esc back' : '↑↓ pick · enter connect · w wake · p pair · x forget · q quit';
    lines.push(this.p('╰' + '─'.repeat(W - 2) + '╯', t.line));
    lines.push(' ' + this.p(keys, t.dim) + ' '.repeat(Math.max(1, W - 2 - A.width(keys) - A.width(os.hostname().replace(/\.local$/, '')))) + this.p(os.hostname().replace(/\.local$/, ''), t.dim));
    const top = Math.max(0, Math.floor((rows - lines.length) / 3)), left = ' '.repeat(Math.max(0, Math.floor((cols - W) / 2)));
    // every line carries the theme's own background (paper), so it looks the same in any terminal
    const body = [];
    for (let i = 0; i < top; i++) body.push('');
    lines.forEach((l) => body.push(left + l));
    while (body.length < rows) body.push('');
    out.write('\x1b[H' + body.slice(0, rows).map((l) => A.paperize(l) + '\x1b[K').join('\r\n') + '\x1b[0m');
  }
}

module.exports = { UI, PIP, INK };
