'use strict';
// dicelink: your Dice PC, from anywhere.
//
//   dicelink                 your Dice PCs (pick one, Enter connects, w wakes it)
//   dicelink pair <code>     add a Dice PC (on the PC: DiceLink, Pair a laptop)
//   dicelink connect [name]  connect straight away (waking it first if it's off)
//   dicelink wake [name]     just turn it on
//   dicelink list            your PCs, and which are on
//   dicelink forget <name>   forget one
//   dicelink --version

const A = require('./ansi');
const Store = require('./store');
const S = require('./seal');
const { Link } = require('./link');
const pkg = require('../package.json');

const HELP = `
  dicelink ${pkg.version}: your Dice PC, from anywhere

  dicelink                  your Dice PCs: pick one, Enter connects (w wakes it)
  dicelink pair <code>      add a Dice PC. Get the code on the PC: DiceLink, Pair a laptop
  dicelink connect [name]   connect now (it's woken up first if it's off)
  dicelink wake [name]      just turn it on
  dicelink list             your Dice PCs, and which are on
  dicelink forget <name>    forget one
  dicelink help             this

  The picture opens in its own window (Chrome or Edge if you have them).
  It's sealed with your pairing code the whole way, and only you have it.
`;

const say = (s) => process.stdout.write(s + '\n');

function pick(c, name) {
  const pc = Store.find(c, name);
  if (pc) return pc;
  if (!c.pcs.length) throw new Error('No Dice PCs yet. On the PC open DiceLink, choose Pair a laptop, then type: dicelink pair <the code>');
  throw new Error(name ? `No Dice PC called "${name}". Your PCs: ${c.pcs.map((p) => p.name).join(', ')}` : `Which one? ${c.pcs.map((p) => p.name).join(', ')}  (like: dicelink connect "${c.pcs[0].name}")`);
}

async function list(c) {
  if (!c.pcs.length) { say('\n  No Dice PCs yet. On the PC open DiceLink, choose Pair a laptop, then type: dicelink pair <the code>\n'); return; }
  say('');
  for (const pc of c.pcs) {
    let st = null;
    try { st = await new Link(pc, { hub: Store.hub() }).status(); } catch (e) { st = { error: e.message }; }
    const mark = st.error ? A.paint('!', { fg: '#ff6f7d' }) : st.on ? A.paint('●', { fg: '#59d499' }) : A.paint('○', { dim: true });
    say(`  ${mark} ${pc.name.padEnd(20)} ${st.error ? st.error : st.on && st.asleep ? 'off like a TV (w wakes it)' : st.on ? 'on now' : 'off'}`);
  }
  say('');
}

async function wake(pc) {
  const link = new Link(pc, { hub: Store.hub() });
  const st = await link.status();
  if (st.on && !st.asleep) { say(`  ${pc.name} is already on.`); return true; }
  say(st.on ? `  ${pc.name} is off like a TV. Ringing its doorbell…` : `  Ringing ${pc.name}'s doorbell…`);
  let told = false;
  link.on('waking', (w) => {
    if (w.helpers && !told) { told = true; say('  A Dice device at home heard it. Waiting for the PC…'); }
    if (!w.helpers && w.waited > 30000 && !told) { told = true; say(st.on ? '  It hasn\'t answered yet. Is DiceLink still on there?' : '  Nothing at home has answered yet. A PC that was shut down all the way needs a Dice device left on at home (your Raspberry Pi, with DiceLink\'s "Help wake" on) to wake it. A Raspberry Pi can only wake from "Turn off", not from "Shut down completely".'); }
  });
  const ok = await link.wake();
  say(ok ? `  ${pc.name} is on.` : `  ${pc.name} didn't wake up. Try again, or turn it on by hand.`);
  return ok;
}

async function connect(pc, c) {
  // (all your other Dice devices are in the same window: Ctrl + Alt + Space switches)
  const link = new Link(pc, { hub: Store.hub(), quality: c.quality, others: c.pcs.filter((p) => p !== pc), prefs: c.prefs });
  link.on('prefs', (p) => { c.prefs = p; Store.save(c); });
  const st = await link.status();
  if ((!st.on || st.asleep) && !(await wake(pc))) return;
  link.on('state', (s, more) => {
    const words = { asking: `  Saying hello to ${pc.name}…`, waiting: `  ${pc.name} is asking the person there…`, connected: `  Connected. ${pc.name} is in the window that opened (Ctrl+Alt+Space there switches devices). Ctrl+C here disconnects.`, refused: `  ${pc.name} said no${more.why ? ': ' + more.why : '.'}`, failed: `  It didn't connect${more.why ? ': ' + more.why : '.'}`, closed: '  Disconnected.' };
    if (words[s]) say(words[s]);
    if (s === 'closed') setTimeout(() => process.exit(0), 300);
  });
  link.on('quality', (q) => { c.quality = q; Store.save(c); });
  await link.open();
  say(link.browser ? `  Opening ${pc.name} in ${link.browser}…` : `  Open this in your browser: ${link.url}`);
  process.on('SIGINT', () => { link.close(); setTimeout(() => process.exit(0), 400); });
  await new Promise(() => {});
}

async function main(argv) {
  const cmd = argv[0] || '';
  const c = Store.load();
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') return say('dicelink ' + pkg.version);
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') return say(HELP);
  if (cmd === 'pair') {
    const code = argv.slice(1).filter((a) => !a.startsWith('--')).join(' ');
    const bytes = S.parseCode(code.replace(/\s+(for|as)\s+.*$/i, ''));
    if (!bytes) throw new Error('That code doesn\'t look right. On the PC open DiceLink and choose Pair a laptop: it shows a code that starts with DL-');
    const nameArg = (argv.find((a) => a.startsWith('--name=')) || '').slice(7);
    const name = (nameArg || 'Dice PC').slice(0, 40);
    const formatted = S.formatCode(bytes);
    c.pcs = c.pcs.filter((p) => S.formatCode(S.parseCode(p.code) || Buffer.alloc(16)) !== formatted);
    const unique = c.pcs.some((p) => p.name === name) ? name + ' ' + (c.pcs.length + 1) : name;
    c.pcs.push({ name: unique, code: formatted, added: Date.now() });
    Store.save(c);
    say(`\n  Paired with ${unique}. Connect with:  dicelink connect${c.pcs.length > 1 ? ' "' + unique + '"' : ''}\n  (Rename it: dicelink pair <code> --name="Living room PC")\n`);
    return undefined;
  }
  if (cmd === 'list' || cmd === 'ls') return list(c);
  if (cmd === 'forget' || cmd === 'rm') {
    const pc = pick(c, argv.slice(1).join(' '));
    c.pcs = c.pcs.filter((p) => p !== pc); Store.save(c);
    return say(`  Forgot ${pc.name}.`);
  }
  if (cmd === 'wake' || cmd === 'on') return wake(pick(c, argv.slice(1).join(' ')));
  if (cmd === 'connect' || cmd === 'open' || cmd === 'go') return connect(pick(c, argv.slice(1).join(' ')), c);
  if (cmd) throw new Error(`"${cmd}" isn't something dicelink does. Type: dicelink help`);
  if (!process.stdout.isTTY || !process.stdin.isTTY) { await list(c); return undefined; }
  const { UI } = require('./ui');
  new UI().start();
  return new Promise(() => {});
}

module.exports = { main, HELP };
