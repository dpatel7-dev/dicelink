'use strict';
// Opening the picture in a window of its own: Chrome, Edge, Brave or Chromium as an "app" window
// (no tabs, no address bar), or your usual browser if none of those are here. Nothing is installed.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MAC_APPS = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium', 'Arc'];
const WIN_PATHS = () => {
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const rel = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'];
  const out = [];
  for (const r of rel) for (const base of pf) out.push(path.join(base, r));
  return out;
};
const LINUX = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser'];

function which(cmd) {
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const f = path.join(dir, cmd);
    try { if (fs.statSync(f).isFile()) return f; } catch { /* not here */ }
  }
  return null;
}

function detach(cmd, args) {
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Open url in an app window. Returns what it used ('Google Chrome', 'your browser'…). */
function openWindow(url, { size = [1440, 900] } = {}) {
  if (process.env.DICELINK_NO_BROWSER === '1') return 'nothing (DICELINK_NO_BROWSER is set)';
  const flags = ['--app=' + url, `--window-size=${size[0]},${size[1]}`, '--no-first-run', '--no-default-browser-check'];
  if (process.platform === 'darwin') {
    for (const name of MAC_APPS) {
      const where = [path.join('/Applications', name + '.app'), path.join(os.homedir(), 'Applications', name + '.app')].find((p) => fs.existsSync(p));
      if (where && detach('open', ['-na', where, '--args'].concat(flags))) return name;
    }
    detach('open', [url]);
    return 'your browser';
  }
  if (process.platform === 'win32') {
    const exe = WIN_PATHS().find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
    if (exe && detach(exe, flags)) return /msedge/i.test(exe) ? 'Microsoft Edge' : /brave/i.test(exe) ? 'Brave' : 'Google Chrome';
    // start "" "url": the default browser
    detach(process.env.ComSpec || 'cmd.exe', ['/c', 'start', '""', url.replace(/&/g, '^&')]);
    return 'your browser';
  }
  for (const b of LINUX) { const f = which(b); if (f && detach(f, flags)) return b; }
  const opener = which('xdg-open') || which('gio');
  if (opener) { detach(opener, opener.endsWith('gio') ? ['open', url] : [url]); return 'your browser'; }
  return null;
}

/** Is a Chromium-type browser here (for the sharpest picture and every key)? */
function hasChromium() {
  if (process.platform === 'darwin') return MAC_APPS.some((n) => fs.existsSync(path.join('/Applications', n + '.app')));
  if (process.platform === 'win32') return WIN_PATHS().some((p) => fs.existsSync(p));
  return LINUX.some((b) => which(b));
}

module.exports = { openWindow, hasChromium, which };
