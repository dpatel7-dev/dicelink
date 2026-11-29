# dicelink

Turn on your Dice PC at home and use it from your laptop, anywhere in the world.
The picture opens in a window of its own (sharp text, smooth movement, sound too), and your
keyboard and mouse work on the PC as if you were sitting at it.

```
╭─ dicelink 1.0.0 ───────────────────────────────────────╮
│   (Ping)     YOUR DICE PCS                               │
│             › ● Living room PC   on now                 │
│               ○ Desk PC          off or asleep          │
│               + Pair a Dice PC                          │
╰─────────────────────────────────────────────────────────╯
 ↑↓ pick · enter connect · w wake · p pair · x forget · q quit
```

On the Dice PC, **DiceLink** is an app (in DiceOS). On your laptop, it's this: a terminal app,
installed like the rest of the suite.

## Install (on your laptop)

**Mac or Linux** (Terminal):

```sh
curl -fsSL https://djp7.pythonanywhere.com/dicelink/install.sh | sh
```

**Windows** (PowerShell):

```powershell
irm https://djp7.pythonanywhere.com/dicelink/install.ps1 | iex
```

No admin password, nothing outside your home folder. It brings its own Node.js if yours is old or missing.

## Set up (once)

1. On the Dice PC: open **DiceLink** and turn it on. It shows a pairing code, like `DL-K7Q2M-4XN9P-…`.
2. On your laptop: `dicelink pair DL-K7Q2M-4XN9P-…  --name="Living room PC"`
3. Optional, to turn the PC on from anywhere: on a Dice device that stays on at home (your Raspberry Pi),
   open DiceLink, choose **Help wake a PC**, and type the same code. In the PC's settings (BIOS),
   turn on **Wake on LAN**, and plug the PC into the router with a cable.

## Use it

```sh
dicelink                     # your PCs: Enter connects, w wakes one
dicelink connect             # straight in (it's woken up first if it's off)
dicelink wake                # just turn it on
dicelink list                # which are on
```

In the window: move the pointer to the top for the bar. **Sharp** for reading, **Smooth** for videos and
games, **Saver** on slow Wi-Fi. The keyboard button has keys your laptop keeps for itself (the Dice key,
Alt+Tab) and can type a whole paragraph for you. Full screen sends every key to the PC (in Chrome and Edge).
On a Mac, ⌘ works as Ctrl on the PC, so ⌘C copies there.

## How it works, and why it's private

- The pairing code is 16 random bytes, made on the PC. Only the PC and your laptop have it.
- The two meet at a mailbox on the suite's website. Everything put in it is **sealed with the code**
  (AES-256-GCM). The website stores scrambled bytes under an address made from the code, never the code.
- After the hello, the picture and your keys go **straight between the two** (WebRTC, encrypted with DTLS-SRTP).
  On strict networks they go through the same TURN relay gossip's calls use, still encrypted end to end.
- **Waking**: the doorbell on the website rings; a Dice device at home that you set up to help hears it and
  sends the PC a Wake-on-LAN packet. A Dice PC that's only "off" like a TV (standby) wakes up by itself.
- What you see is DiceOS's desktop (DiceWeb). Apps that open their own windows beside it (a game, say)
  may not show in the picture.

Files: `~/.dicelink/config.json` (your PCs and their codes, readable only by you).
Uninstall: `rm -rf ~/.dicelink ~/.local/bin/dicelink` (Windows: delete `%USERPROFILE%\.dicelink`).

MIT license.
