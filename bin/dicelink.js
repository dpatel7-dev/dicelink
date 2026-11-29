#!/usr/bin/env node
'use strict';
require('../src/cli').main(process.argv.slice(2)).catch((e) => {
  process.stderr.write('\n  dicelink: ' + (e && e.message ? e.message : e) + '\n\n');
  process.exit(1);
});
