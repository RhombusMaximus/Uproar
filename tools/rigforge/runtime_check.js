// Runtime parity check: python FK (forge.py expected) vs js/bones.js consumer.
const puppeteer = require('/home/hermes/.hermes/cache/scratch/node_modules/puppeteer-core');
const fs = require('fs');
const CHROME = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : require('child_process').execSync("which chromium chromium-browser google-chrome-stable 2>/dev/null | head -1").toString().trim();
const rigFile = process.argv[2] || '/home/hermes/uproar/tools/rigforge/character/build/rig.json';
const frames = JSON.parse(process.argv[3] || '[0, 15, 30, 45]');
(async () => {
  const b = await puppeteer.launch({executablePath: CHROME, headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('http://localhost:8901/', {waitUntil: 'domcontentloaded'});
  const rigText = fs.readFileSync(rigFile, 'utf8');
  const out = await p.evaluate((t, frames) => {
    BoneRig.load(t);
    const res = {};
    for (const f of frames) res[f] = BoneRig.sample('bend', f).map(b => ({name: b.name, tip: [+b.tx.toFixed(6), +b.ty.toFixed(6)], angle: +b.a.toFixed(6)}));
    return JSON.stringify(res);
  }, rigText, frames);
  console.log(out);
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
