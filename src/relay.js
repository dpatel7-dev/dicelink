'use strict';
// Talking to the meeting point on the website (/dice/link/...). Small JSON requests only:
// the picture itself never goes through here.

const http = require('http');
const https = require('https');
const pkg = require('../package.json');

function request(base, method, route, body, timeout = 15000) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(base + route); } catch (e) { reject(new Error('That website address looks wrong: ' + base)); return; }
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(u, {
      method, timeout,
      headers: Object.assign({ Accept: 'application/json', 'User-Agent': 'dicelink/' + pkg.version }, data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}),
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let j = null;
        try { j = JSON.parse(text); } catch { /* not JSON */ }
        if (res.statusCode >= 400 || !j) return reject(new Error((j && j.error) || ('The website answered ' + res.statusCode + '.')));
        resolve(j);
      });
    });
    req.on('timeout', () => req.destroy(new Error('The website took too long to answer.')));
    req.on('error', (e) => reject(new Error(/ENOTFOUND|EAI_AGAIN/.test(e.code || '') ? 'No internet (couldn\'t find ' + u.host + ').' : e.message)));
    if (data) req.write(data);
    req.end();
  });
}

class Relay {
  constructor(base) { this.base = base; }
  ice() { return request(this.base, 'GET', '/dice/link/ice').then((r) => r.ice || []); }
  state(id) { return request(this.base, 'GET', `/dice/link/${id}/state`); }
  recv(id, me, after) { return request(this.base, 'GET', `/dice/link/${id}/recv?me=${encodeURIComponent(me)}&after=${after || 0}`); }
  send(id, to, from, box) { return request(this.base, 'POST', `/dice/link/${id}/send`, { to, from, box }); }
  wake(id) { return request(this.base, 'POST', `/dice/link/${id}/wake`, {}); }
}

module.exports = { Relay, request };
