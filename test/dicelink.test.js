'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

process.env.DICELINK_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dicelink-test-'));
process.env.DICELINK_NO_BROWSER = '1';
const S = require('../src/seal');
const Store = require('../src/store');
const { Link } = require('../src/link');

test('pairing codes: written to be typed, read back however they were typed', () => {
  const bytes = crypto.randomBytes(16);
  const code = S.formatCode(bytes);
  assert.match(code, /^DL-[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{1,5}){5}$/);
  assert.deepStrictEqual(S.parseCode(code), bytes);
  assert.deepStrictEqual(S.parseCode(code.toLowerCase().replace(/-/g, ' ')), bytes);
  assert.deepStrictEqual(S.parseCode(code.replace(/^DL-/, '')), bytes);
  assert.strictEqual(S.parseCode('DL-ABCDE'), null);
  assert.strictEqual(S.parseCode(''), null);
  // the website's address and the key are different things, and the same every time
  assert.match(S.linkId(bytes), /^[0-9a-f]{32}$/);
  assert.notStrictEqual(S.linkId(bytes), S.linkKey(bytes).toString('hex').slice(0, 32));
  assert.strictEqual(S.linkId(bytes), S.linkId(Buffer.from(bytes)));
});

test('sealed messages open only with the right code, and only as they were', () => {
  const key = S.linkKey(crypto.randomBytes(16));
  const box = S.seal(key, { t: 'offer', sdp: 'v=0' });
  assert.deepStrictEqual(S.open(key, box), { t: 'offer', sdp: 'v=0' });
  assert.strictEqual(S.open(S.linkKey(crypto.randomBytes(16)), box), null);
  const raw = Buffer.from(box, 'base64url'); raw[20] ^= 1;
  assert.strictEqual(S.open(key, raw.toString('base64url')), null);
  assert.strictEqual(S.open(key, 'nonsense'), null);
});

test('a browser (Dice, with WebCrypto) and dicelink read each other\'s messages', async () => {
  const bytes = crypto.randomBytes(16);
  const subtle = globalThis.crypto.subtle;
  const keyBytes = await subtle.digest('SHA-256', Buffer.concat([Buffer.from('dicelink key'), bytes]));
  assert.deepStrictEqual(Buffer.from(keyBytes), S.linkKey(bytes));
  const k = await subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  // as Dice seals it
  const iv = crypto.randomBytes(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, k, Buffer.from(JSON.stringify({ t: 'answer', sdp: 'x' })));
  const box = Buffer.concat([iv, Buffer.from(ct)]).toString('base64url');
  assert.deepStrictEqual(S.open(S.linkKey(bytes), box), { t: 'answer', sdp: 'x' });
  // as dicelink seals it
  const mine = Buffer.from(S.seal(S.linkKey(bytes), { t: 'offer' }), 'base64url');
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: mine.subarray(0, 12) }, k, mine.subarray(12));
  assert.deepStrictEqual(JSON.parse(Buffer.from(plain).toString()), { t: 'offer' });
});

// a pretend website (the mailbox) and a pretend Dice PC that answers
function fakeHub() {
  const boxes = {};
  let n = 0;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (o) => { const b = JSON.stringify(o); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(b); };
    if (u.pathname === '/dice/link/ice') return send({ ice: [] });
    const m = u.pathname.match(/^\/dice\/link\/([0-9a-f]{32})\/(send|recv|state|wake)$/);
    if (!m) { res.writeHead(404); return res.end('{}'); }
    const box = boxes[m[1]] || (boxes[m[1]] = { msgs: [], on: true, asleep: !!srv.asleep });
    if (m[2] === 'state') { const st = { on: box.on, asleep: !!box.asleep, seen: 1, wake: !!box.rang, helpers: 0 }; if (box.rang && box.asleep && ++box.looks > 1) box.asleep = false; return send(st); }
    if (m[2] === 'wake') { box.rang = true; box.looks = 0; srv.rings = (srv.rings || 0) + 1; return send({ ok: true }); }
    if (m[2] === 'recv') { const me = u.searchParams.get('me'), after = +u.searchParams.get('after'); return send({ n, on: box.on, msgs: box.msgs.filter((x) => x.to === me && x.n > after) }); }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const j = JSON.parse(body);
      box.msgs.push({ n: ++n, to: j.to, from: j.from, box: j.box });
      // the "PC": answers an offer
      if (j.to === 'host') {
        const key = srv.key, x = S.open(key, j.box);
        if (x && x.t === 'offer') box.msgs.push({ n: ++n, to: x.v, from: 'host', box: S.seal(key, { t: 'answer', sdp: 'answer-for:' + x.sdp, name: 'Living room PC' }) });
        if (x && x.t === 'bye') srv.byes = (srv.byes || 0) + 1;
      }
      send({ ok: true });
    });
    return undefined;
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

test('a connection: the offer goes in sealed, the answer comes back', async () => {
  const srv = await fakeHub();
  const bytes = crypto.randomBytes(16);
  srv.key = S.linkKey(bytes);
  const link = new Link({ name: 'PC', code: S.formatCode(bytes) }, { hub: `http://127.0.0.1:${srv.address().port}` });
  assert.strictEqual((await link.status()).on, true);
  await link.open();
  const base = `http://127.0.0.1:${link.port}/${link.token}/`;
  // the viewer page
  const page = await (await fetch(base)).text();
  assert.match(page, /DiceLink/);
  assert.doesNotMatch(page, /__CONFIG__/);
  // another website can't use it, and a wrong address gets nothing
  assert.strictEqual((await fetch(base + 'api/offer', { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' })).status, 403);
  assert.strictEqual((await fetch(`http://127.0.0.1:${link.port}/wrong/api/hello`)).status, 404);
  const r = await (await fetch(base + 'api/offer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sdp: 'v=0 offer' }) })).json();
  assert.deepStrictEqual([r.ok, r.sdp, r.name], [true, 'answer-for:v=0 offer', 'Living room PC']);
  link.close();
  await new Promise((ok) => setTimeout(ok, 200));
  assert.strictEqual(srv.byes, 1);
  srv.close();
});

test('one window, all your Dice devices: each has its own line, and the window remembers its settings', async () => {
  const srv = await fakeHub();
  const a = crypto.randomBytes(16), b = crypto.randomBytes(16);
  srv.key = S.linkKey(b);   // (the pretend hub answers with this key: the second device's)
  const saved = [];
  const link = new Link({ name: 'Living room Pi', code: S.formatCode(a) }, { hub: `http://127.0.0.1:${srv.address().port}`, others: [{ name: 'Desk PC', code: S.formatCode(b) }, { name: 'Broken', code: 'nope' }], prefs: { side: { 'Desk PC': 'left' } } });
  link.on('prefs', (p) => saved.push(p));
  link.ice = [];
  await link.serve(0);
  const base = `http://127.0.0.1:${link.port}/${link.token}/`;
  const post = async (route, body) => (await fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  // the page knows them all (a bad code is left out), and its own settings
  const page = await (await fetch(base)).text();
  const cfg = JSON.parse(page.match(/var C = (\{.*?\});/)[1]);
  assert.deepStrictEqual(cfg.devices.map((d) => d.name), ['Living room Pi', 'Desk PC']);
  assert.strictEqual(cfg.prefs.side['Desk PC'], 'left');
  const dv = await (await fetch(base + 'api/devices')).json();
  assert.deepStrictEqual(dv.devices.map((d) => [d.d, d.on]), [[0, true], [1, true]]);
  // an offer for the second device goes to its mailbox, sealed with its code
  const r = await post('api/offer', { d: 1, sdp: 'v=0 desk' });
  assert.deepStrictEqual([r.ok, r.sdp], [true, 'answer-for:v=0 desk']);
  // the switcher's settings come back to be kept
  await post('api/prefs', { prefs: { side: { 'Desk PC': 'above' }, capture: { 'Living room Pi': 'USB Video' } } });
  assert.strictEqual(saved.pop().capture['Living room Pi'], 'USB Video');
  // the window closing ends them all
  let closed = false;
  link.on('state', (st) => { if (st === 'closed') closed = true; });
  await post('api/gone', {});
  assert.ok(closed);
  await new Promise((ok) => setTimeout(ok, 200));
  assert.strictEqual(srv.byes, 1);   // (only the one that had said hello)
  link.close();
  srv.close();
});

test('a PC that is only "off" like a TV gets its doorbell rung, and wakes', async () => {
  const srv = await fakeHub();
  srv.asleep = true; // the PC says hello, but its screen is off
  const link = new Link({ name: 'PC', code: S.formatCode(crypto.randomBytes(16)) }, { hub: `http://127.0.0.1:${srv.address().port}` });
  const st = await link.status();
  assert.deepStrictEqual([st.on, st.asleep], [true, true]);
  assert.ok(await link.wake(20000));
  assert.strictEqual(srv.rings, 1);
  srv.close();
});

test('your PCs are remembered, privately', () => {
  const c = Store.load();
  c.pcs.push({ name: 'Living room PC', code: S.formatCode(crypto.randomBytes(16)) }, { name: 'Desk', code: S.formatCode(crypto.randomBytes(16)) });
  Store.save(c);
  const again = Store.load();
  assert.strictEqual(again.pcs.length, 2);
  assert.strictEqual(Store.find(again, 'living').name, 'Living room PC');
  assert.strictEqual(Store.find(again, ''), null); // two of them: which?
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(Store.file()).mode & 0o777, 0o600);
});
