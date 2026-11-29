'use strict';
// What dicelink remembers, in ~/.dicelink (or %USERPROFILE%\.dicelink on Windows):
//   config.json   your Dice PCs: each one's name and pairing code, and how sharp you like the picture
//   hub           the website to meet at (written by the installer when you install from the website)
// The pairing codes are like keys to the PCs: the file is only readable by you.

const fs = require('fs');
const os = require('os');
const path = require('path');

const home = () => process.env.DICELINK_HOME || path.join(os.homedir(), '.dicelink');
const file = () => path.join(home(), 'config.json');
const QUALITIES = ['sharp', 'smooth', 'saver'];

function load() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { c = {}; }
  if (!c || typeof c !== 'object') c = {};
  c.pcs = Array.isArray(c.pcs) ? c.pcs.filter((p) => p && typeof p.code === 'string' && typeof p.name === 'string') : [];
  if (!QUALITIES.includes(c.quality)) c.quality = 'sharp';
  return c;
}

function save(c) {
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  const tmp = file() + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file());
  try { fs.chmodSync(file(), 0o600); } catch { /* Windows */ }
}

function hub() {
  const env = String(process.env.DICELINK_HUB || '').trim();
  if (/^https?:\/\//.test(env)) return env.replace(/\/+$/, '');
  try { const h = fs.readFileSync(path.join(home(), 'hub'), 'utf8').trim(); if (/^https?:\/\//.test(h)) return h.replace(/\/+$/, ''); } catch { /* not set */ }
  return 'https://djp7.pythonanywhere.com';
}

/** Find a PC by (part of) its name; the only one if there's one; null if none or not sure which. */
function find(c, name) {
  if (!c.pcs.length) return null;
  if (!name) return c.pcs.length === 1 ? c.pcs[0] : null;
  const n = String(name).toLowerCase();
  return c.pcs.find((p) => p.name.toLowerCase() === n) || c.pcs.filter((p) => p.name.toLowerCase().includes(n)).sort((a, b) => a.name.length - b.name.length)[0] || null;
}

module.exports = { home, file, load, save, hub, find, QUALITIES };
