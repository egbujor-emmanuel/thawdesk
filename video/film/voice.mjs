// Records every line with Lily, two at a time. Lines already recorded are kept.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
const LILY = 'pFZP5JQG7iQjIQuC4Bku';
const jobs = Object.entries(JSON.parse(readFileSync('lines.json', 'utf8'))).filter(([id]) => !existsSync(`voice/${id}.mp3`));
const one = async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await new Promise((done) => execFile('node', ['tts.mjs', LILY, `voice/${j[0]}`, j[1]], (e, out, err) => { console.log((out || err || String(e)).trim()); done(); })); };
await Promise.all([one(), one()]);
