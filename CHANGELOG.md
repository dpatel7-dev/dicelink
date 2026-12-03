# Changelog

## 1.2.1

- **When the line doesn't open, it says why:** which ways each end offered (on this network, over the internet, through the relay), whether the relay is missing, and what to try. It gives up after 30 seconds instead of saying "Opening a direct line for the picture" for ever.
- With DiceOS 2.11.1, a Dice device at home gives its real address on the home network, so the line opens on Wi-Fi that hides ".local" names.

## 1.2.0

- **All your Dice devices in one window, and a switcher.** Press **Ctrl + Alt + Space** in the DiceLink window (or click the name in its bar) to switch between this computer and each Dice device you've paired: your Pi, your PC. Each one keeps its own line open, so switching back is instant, and only the one you're looking at sends its picture.
- **Control, like Deskflow.** Choose Control and your mouse and keys go to the device while you look at its own screen (the TV beside you, say): the DiceLink window goes full screen and holds the pointer, and no picture comes over, so it's quick even on slow Wi-Fi. Push the mouse off the side of its screen that faces this computer (you pick which side, per device) to come back, or press Ctrl + Alt + Space. It needs no admin password and nothing installed beyond dicelink, because the browser window does the catching.
- **The picture through a cable.** With a USB HDMI capture adapter (the device's HDMI goes into it, and it plugs into this computer's USB), choose it as the device's Picture in the switcher: the screen comes through the cable, with no delay and no Wi-Fi, while your keys and mouse still go over the network. DiceLink remembers it, and uses it whenever it's plugged in.
- The DiceLink window uses the same address each time it can (port 47410), so the browser remembers that it may use the capture adapter.
- Works with DiceOS 2.11 or newer for the quickest Control (older DiceOS keeps sending the picture you aren't looking at).

## 1.1.0

- The doorbell works on a PC that's only "off" like a TV. It used to say the PC was "already on" (it was, with
  its screen off) and not ring. Now it rings, and waits until the screen is really back.
- The list of PCs says which ones are off like a TV (`w` wakes them).
- When nothing at home answers, it says what's needed: a Dice device left on with "Help wake", and that a
  Raspberry Pi only wakes from "Turn off", not from "Shut down completely".

## 1.0.0

- The first dicelink: your Dice PCs in the terminal, which are on, and Enter to connect.
- The picture in its own window: Sharp, Smooth or Saver, sound, full screen with every key, the Dice key and
  Alt+Tab from the keyboard button, typing a whole paragraph for you. ⌘ works as Ctrl on a Mac.
- Pairing with a code from the PC. Every message on the way in is sealed with it.
- Waking a PC from anywhere: the doorbell, and a Dice device at home that answers it.
- Mac, Linux and Windows. Installs without admin rights.
