'use strict';
// One connection to one Dice PC.
//
//   1. Is it on? (the website keeps a light for it). If not, ring its doorbell: a Dice device at home
//      (your Raspberry Pi, say) hears it and wakes the PC with a Wake-on-LAN packet. A Dice PC that's
//      only "off" like a TV (standby) wakes up by itself.
//   2. Open a window here with the viewer page (web/viewer.html), served from this computer only.
//   3. The page makes a WebRTC offer; this seals it and leaves it in the PC's mailbox, then waits
//      for the PC's sealed answer. After that the picture, the sound and your keys go straight
//      between the two (or through the TURN relay, if a network is strict), encrypted all the way.
//
// One window holds all your Dice devices (opts.others): the switcher (Ctrl + Alt + Space) goes between
// them, and this computer, without a new window each time. Each has its own line; d in the page's
// requests says which (0 is the one you connected to).

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');
const { Relay } = require('./relay');
const S = require('./seal');
const { openWindow } = require('./open');
const pkg = require('../package.json');

const WEB = path.join(__dirname, '..', 'web');
const PORT = Number(process.env.DICELINK_PORT || 47410);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Link extends EventEmitter {
  /** pc: { name, code }, opts: { hub, quality, others: [{ name, code }], prefs: {} } */
  constructor(pc, opts = {}) {
    super();
    this.pc = pc;
    this.bytes = S.parseCode(pc.code);
    if (!this.bytes) throw new Error('That pairing code for ' + pc.name + ' doesn\'t look right. Pair again: dicelink pair <code>');
    this.id = S.linkId(this.bytes);
    this.key = S.linkKey(this.bytes);
    this.relay = new Relay(opts.hub);
    this.quality = opts.quality || 'sharp';
    this.me = 'viewer:' + crypto.randomBytes(6).toString('base64url');
    this.after = 0;
    this.server = null;
    this.token = crypto.randomBytes(18).toString('base64url');
    this.state = 'idle';
    this.closed = false;
    // the others you've paired, for the switcher (a bad code is left out, not fatal)
    this.peers = [this];
    for (const o of opts.others || []) {
      try { this.peers.push(new Link(o, { hub: opts.hub, quality: this.quality })); } catch { /* left out */ }
    }
    // the window's own settings (which side each device is on, the HDMI capture adapter): kept by the caller
    this.prefs = opts.prefs && typeof opts.prefs === 'object' ? opts.prefs : {};
  }

  set(state, more) { this.state = state; this.emit('state', state, more || {}); }

  async status() { return this.relay.state(this.id); }

  /** Ring the doorbell, then wait until the PC is on (or give up after `wait` ms). */
  async wake(wait = 180000) {
    await this.relay.wake(this.id);
    const until = Date.now() + wait;
    let rang = Date.now();
    while (!this.closed && Date.now() < until) {
      const s = await this.relay.state(this.id).catch(() => null);
      // on, and awake (a PC that's only "off" like a TV still says hello, with asleep: true)
      if (s && s.on && !s.asleep) return true;
      this.emit('waking', { helpers: s ? s.helpers : 0, waited: Date.now() - (until - wait) });
      // ring again now and then (the doorbell rings for a couple of minutes each time)
      if (Date.now() - rang > 100000) { rang = Date.now(); this.relay.wake(this.id).catch(() => {}); }
      await sleep(3000);
    }
    return false;
  }

  /** The viewer window, and everything after. Resolves when the window is open. */
  async open() {
    this.ice = await this.relay.ice().catch(() => [{ urls: ['stun:stun.l.google.com:19302'] }]);
    await this.serve();
    const url = `http://127.0.0.1:${this.port}/${this.token}/`;
    this.url = url;
    this.set('opening', { url });
    this.browser = openWindow(url);
    return url;
  }

  /** The viewer's address: the same port each time if it's free (so the browser remembers that it may use
   *  your HDMI capture adapter), any free one if not. */
  serve(port = PORT) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this.handle(req, res).catch((e) => this.json(res, 500, { ok: false, error: e.message })));
      srv.once('error', (e) => { if (port && e.code === 'EADDRINUSE') resolve(this.serve(0)); else reject(e); });
      srv.listen(port, '127.0.0.1', () => { this.server = srv; this.port = srv.address().port; resolve(); });
    });
  }

  json(res, code, obj) {
    const body = Buffer.from(JSON.stringify(obj));
    res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    res.end(body);
  }

  async handle(req, res) {
    // only this computer, only our own address (no other website can poke it)
    const host = String(req.headers.host || '');
    if (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`) return this.json(res, 403, { ok: false });
    const u = new URL(req.url, `http://${host}`);
    const parts = u.pathname.split('/');
    if (parts[1] !== this.token) return this.json(res, 404, { ok: false });
    const route = parts.slice(2).join('/');
    if (route === '' && req.method === 'GET') {
      const devices = this.peers.map((p, i) => ({ d: i, name: p.pc.name }));
      const page = fs.readFileSync(path.join(WEB, 'viewer.html'), 'utf8')
        .replace('__CONFIG__', JSON.stringify({ name: this.pc.name, quality: this.quality, version: pkg.version, platform: process.platform, host: os.hostname().replace(/\.local$/, ''), devices, prefs: this.prefs }).replace(/</g, '\\u003c'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'" });
      return res.end(page);
    }
    const origin = req.headers.origin;
    if (origin && origin !== `http://${host}`) return this.json(res, 403, { ok: false });
    if (route === 'api/hello') return this.json(res, 200, { ok: true, name: this.pc.name, ice: this.ice, quality: this.quality });
    // which of your devices are on (for the switcher)
    if (route === 'api/devices') {
      const st = await Promise.all(this.peers.map((p) => p.status().catch(() => null)));
      return this.json(res, 200, { ok: true, devices: this.peers.map((p, i) => ({ d: i, name: p.pc.name, on: !!(st[i] && st[i].on), asleep: !!(st[i] && st[i].asleep), known: !!st[i] })) });
    }
    if (req.method !== 'POST') return this.json(res, 405, { ok: false });
    const body = await new Promise((ok) => { const c = []; req.on('data', (x) => c.push(x)); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(c).toString('utf8') || '{}')); } catch { ok({}); } }); });
    const d = Number.isInteger(body.d) && body.d >= 0 && body.d < this.peers.length ? body.d : 0;
    const peer = this.peers[d];
    if (route === 'api/offer') return this.json(res, 200, await peer.offer(body));
    if (route === 'api/state') { if (d === 0) this.set(String(body.state || ''), body); else this.emit('peer', peer.pc.name, String(body.state || ''), body); return this.json(res, 200, { ok: true }); }
    // one device's line ends (the switcher's Disconnect); "gone": the window closed, so all of them
    if (route === 'api/bye') { peer.sayBye(); return this.json(res, 200, { ok: true }); }
    if (route === 'api/gone') { this.peers.forEach((p) => p.sayBye()); this.set('closed'); return this.json(res, 200, { ok: true }); }
    if (route === 'api/wake') { peer.wake().catch(() => {}); return this.json(res, 200, { ok: true }); }
    if (route === 'api/prefs') {
      const p = body.prefs && typeof body.prefs === 'object' ? body.prefs : {};
      const txt = JSON.stringify(p);
      this.prefs = txt.length < 8000 ? JSON.parse(txt) : {};
      this.emit('prefs', this.prefs);
      return this.json(res, 200, { ok: true });
    }
    if (route === 'api/quality') { this.quality = String(body.quality || this.quality); this.emit('quality', this.quality); return this.json(res, 200, { ok: true }); }
    return this.json(res, 404, { ok: false });
  }

  /** The page's offer goes to the PC; its answer comes back (or why not). */
  async offer(m) {
    if (typeof m.sdp !== 'string' || m.sdp.length > 60000) return { ok: false, error: 'That offer didn\'t look right.' };
    this.said = false;
    this.set('asking');
    // what's already in the mailbox isn't for this offer
    try { const r = await this.relay.recv(this.id, this.me, 0); this.after = r.n || 0; } catch { /* fine */ }
    const box = S.seal(this.key, { t: 'offer', sdp: m.sdp, v: this.me, from: os.hostname().replace(/\.local$/, ''), quality: this.quality, screen: m.screen || null, at: Date.now() });
    await this.relay.send(this.id, 'host', this.me, box);
    const until = Date.now() + 40000;
    let asked = false;
    while (!this.closed && Date.now() < until) {
      await sleep(asked ? 700 : 400);
      asked = true;
      let r;
      try { r = await this.relay.recv(this.id, this.me, this.after); } catch { continue; }
      this.after = Math.max(this.after, r.n || 0);
      for (const msg of r.msgs || []) {
        const x = S.open(this.key, msg.box);
        if (!x || msg.from !== 'host') continue;
        if (x.t === 'answer' && typeof x.sdp === 'string') { this.set('answered'); return { ok: true, sdp: x.sdp, screen: x.screen || null, name: x.name || this.pc.name }; }
        if (x.t === 'no') { this.set('refused', { why: x.why }); return { ok: false, error: x.why || 'The PC said no.' }; }
        if (x.t === 'wait') this.set('waiting', { why: x.why });
      }
      if (!r.on) this.set('quiet');
    }
    return { ok: false, error: 'The PC didn\'t answer. Is DiceLink turned on there?' };
  }

  /** Tell the device this line is over (once per hello). */
  sayBye() {
    if (this.said || this.state === 'idle') return;
    this.said = true;
    this.relay.send(this.id, 'host', this.me, S.seal(this.key, { t: 'bye', v: this.me, at: Date.now() })).catch(() => {});
  }

  bye() {
    this.peers.forEach((p) => p.sayBye());
    this.set('closed');
  }

  close() {
    this.closed = true;
    this.peers.forEach((p) => { p.closed = true; });
    this.bye();
    if (this.server) { try { this.server.close(); } catch { /* gone */ } }
  }
}

module.exports = { Link };
