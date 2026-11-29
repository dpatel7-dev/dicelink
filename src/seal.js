'use strict';
// The pairing code, and sealing what the PC and the laptop say to each other on the way in.
//
// A pairing code is 16 random bytes (made on the PC), written so it's easy to type:
//   DL-K7Q2M-4XN9P-ZB3RT-W8HVA-6CJE   (Crockford base32: no I, L, O or U, so nothing looks alike)
// From those bytes come two different things:
//   the mailbox address on the website   sha256("dicelink id" + bytes), first 32 hex
//   the key that seals every message      sha256("dicelink key" + bytes)   (AES-256-GCM)
// The website only ever sees the address and sealed bytes. Without the code, nobody can read
// a message, or make one the PC would believe.

const crypto = require('crypto');

const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function b32(buf) {
  let bits = 0, val = 0, out = '';
  for (const byte of buf) {
    val = (val << 8) | byte; bits += 8;
    while (bits >= 5) { out += ABC[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ABC[(val << (5 - bits)) & 31];
  return out;
}

function unb32(s) {
  const clean = String(s).toUpperCase().replace(/[O]/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  let bits = 0, val = 0;
  const out = [];
  for (const ch of clean) {
    const v = ABC.indexOf(ch);
    if (v < 0) return null;
    val = (val << 5) | v; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** 16 bytes -> "DL-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-X" */
function formatCode(bytes) {
  const s = b32(bytes);
  return 'DL-' + s.match(/.{1,5}/g).join('-');
}

/** What someone typed -> the 16 bytes, or null. Spaces, dashes and small letters are fine. */
function parseCode(text) {
  const t = String(text || '').trim().replace(/^dl[-\s]*/i, '');
  const bytes = unb32(t);
  return bytes && bytes.length === 16 ? bytes : null;
}

const linkId = (bytes) => crypto.createHash('sha256').update(Buffer.concat([Buffer.from('dicelink id'), bytes])).digest('hex').slice(0, 32);
const linkKey = (bytes) => crypto.createHash('sha256').update(Buffer.concat([Buffer.from('dicelink key'), bytes])).digest();

/** Seal something (any JSON) for the other side: base64url(iv + ciphertext + tag). */
function seal(key, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final(), c.getAuthTag()]);
  return Buffer.concat([iv, body]).toString('base64url');
}

/** Open a sealed message. null if it was made with another key, or changed on the way. */
function open(key, box) {
  try {
    const raw = Buffer.from(String(box), 'base64url');
    if (raw.length < 12 + 16 + 2) return null;
    const iv = raw.subarray(0, 12), tag = raw.subarray(raw.length - 16), body = raw.subarray(12, raw.length - 16);
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8'));
  } catch {
    return null;
  }
}

module.exports = { b32, unb32, formatCode, parseCode, linkId, linkKey, seal, open };
