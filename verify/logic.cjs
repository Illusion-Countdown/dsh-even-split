/* Exercise the real client source's pure geometry helpers by evaluating the
   module text with an appended return, so nothing is re-implemented here. */
const fs = require('node:fs')
const source = fs.readFileSync(__dirname + '/../client.js', 'utf8')
const fakeWindow = { __ModuleLoader__: { load() {} } }
const internals = new Function('window', source + '\n;return { parseTracks, desiredRight };')(fakeWindow)

let failures = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) { failures += 1; console.log(`FAIL ${label}: got ${JSON.stringify(actual)} want ${JSON.stringify(expected)}`) }
  else console.log(`ok   ${label} -> ${JSON.stringify(actual)}`)
}

// The frame publishes used track sizes in px; the screenshot's shape is
// sidebar 280 / conversation 640 / panel 620.
check('parse used tracks', internals.parseTracks('280px 640px 620px'), [280, 640, 620])
check('parse collapsed rail', internals.parseTracks('56px 900px 120px'), [56, 900, 120])
check('parse drawer (no sidebar)', internals.parseTracks('0px 800px 800px'), [0, 800, 800])
check('parse closed column', internals.parseTracks('280px 1000px 0px'), [280, 1000, 0])
check('parse subpixel', internals.parseTracks('279.5px 640.25px 619.75px'), [279.5, 640.25, 619.75])
check('parse unresolved', internals.parseTracks('none'), null)
check('parse two tracks', internals.parseTracks('280px 640px'), null)
check('parse garbage', internals.parseTracks(''), null)

check('desired right (uneven)', internals.desiredRight(640, 620), 630)
check('desired right (already even)', internals.desiredRight(630, 630), 630)
check('desired right (closed)', internals.desiredRight(1000, 0), null)
check('desired right (no centre)', internals.desiredRight(0, 500), null)
check('desired right (narrow frame)', internals.desiredRight(400, 320), 360)
check('desired right (subpixel)', internals.desiredRight(640.25, 619.75), 630)

// 1280px window, 280px sidebar -> 500 / 500.
check('1280 window target', internals.desiredRight(500, 500), 500)
// Sidebar collapsed to a 56px rail -> (1280 - 56) / 2.
check('collapsed window target', internals.desiredRight(612, 612), 612)

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
