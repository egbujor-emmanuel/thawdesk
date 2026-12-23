// Joins the filmed scenes, draws the address bar, and mixes the voice, clicks and music.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { FPS, openBrowser, shifted } from './recorder.mjs';

const ORDER = ['s01', 's03', 's05', 's06', 's07', 's08', 's09', 's10', 's11', 's12', 's13'];
const MUSIC = 0.14;
const LOUDNESS = -15;
const run = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
mkdirSync('out', { recursive: true });

const clips = ORDER.map((id) => ({ id, ...JSON.parse(readFileSync(`clips/${id}.json`, 'utf8')) }));

// The bar above each page: whose turn it is, and the address.
const browser = await openBrowser();
const page = await browser.newPage({ viewport: { width: 1600, height: 50 }, deviceScaleFactor: 1.2 });
await page.goto('http://localhost:5400/bar.html');
const esc = (t) => t.replace(/[<&]/g, (c) => ({ '<': '&lt;', '&': '&amp;' })[c]);
for (const clip of clips) {
  for (const [i, bar] of clip.bars.entries()) {
    await page.evaluate(([url, who]) => { document.querySelector('#url').innerHTML = url; document.querySelector('#who').innerHTML = who; return document.fonts.ready; }, [esc(bar.url), esc(bar.who)]);
    await page.screenshot({ path: `out/${clip.id}-bar${i}.png` });
  }
}
await browser.close();

for (const clip of clips) {
  const out = `out/${clip.id}.mp4`;
  const encode = ['-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-an', out];
  if (!clip.bar) { run('-i', `clips/${clip.id}.mp4`, '-vf', 'scale=1920:1080', ...encode); continue; }
  const steps = clip.bars.map((bar, i) => {
    const until = clip.bars[i + 1]?.from ?? clip.seconds + 1;
    return `[v${i}][${i + 1}:v]overlay=0:0:enable='between(t,${bar.from.toFixed(3)},${(until - 0.001).toFixed(3)})'[v${i + 1}]`;
  });
  run('-i', `clips/${clip.id}.mp4`, ...clip.bars.flatMap((_, i) => ['-i', `out/${clip.id}-bar${i}.png`]),
    '-filter_complex', [`[0:v]scale=1920:1020,pad=1920:1080:0:60[v0]`, ...steps].join(';'), '-map', `[v${steps.length}]`, ...encode);
}
writeFileSync('out/list.txt', clips.map(({ id }) => `file '${id}.mp4'`).join('\n'));
run('-f', 'concat', '-i', 'out/list.txt', '-c', 'copy', 'out/picture.mp4');

// Sound. Every item is delayed to its place in the whole film.
const SFX = { click: ['click-a', 'click-b', 'click-c'], key: ['key'], pop: ['pop'], riser: ['riser'], stamp: ['stamp'] };
const LEVEL = { click: 0.5, key: 0.22, pop: 0.4, riser: 0.3, stamp: 0.4 };
const inputs = [];
const filters = [];
const place = (file, at, chain) => { filters.push(`[${inputs.length}:a]aresample=48000,aformat=channel_layouts=stereo,${chain}adelay=${Math.max(0, Math.round(at * 1000))}:all=1[a${inputs.length}]`); inputs.push(file); };
let start = 0;
const chapters = [];
for (const clip of clips) {
  chapters.push({ id: clip.id, at: start });
  for (const [line, at] of Object.entries(clip.lines)) {
    const { cut } = shifted(line);
    if (!cut) { place(`voice/${line}.mp3`, start + at, ''); continue; }
    place(`voice/${line}.mp3`, start + at, `atrim=0:${cut.at},afade=t=out:st=${cut.at - 0.03}:d=0.03,`);
    place(`voice/${line}.mp3`, start + at + cut.at + cut.seconds, `atrim=${cut.at},asetpts=PTS-STARTPTS,`);
  }
  clip.sounds.forEach(({ at, sound }, i) => { const files = SFX[sound]; place(`sfx/${files[i % files.length]}.mp3`, start + at, `volume=${LEVEL[sound]},`); });
  start += clip.seconds;
}
const total = start;
const voices = inputs.length;
inputs.push('sfx/bed.wav');
filters.push(`[${voices}:a]aresample=48000,aformat=channel_layouts=stereo,aloop=-1:2e9,atrim=0:${total},volume=${MUSIC},afade=t=in:d=1.2,afade=t=out:st=${total - 2.2}:d=2.2[a${voices}]`);
const mix = `${inputs.map((_, i) => `[a${i}]`).join('')}amix=inputs=${inputs.length}:normalize=0,loudnorm=I=${LOUDNESS}:TP=-1.5:LRA=9,aresample=48000[mix]`;
run(...inputs.flatMap((f) => ['-i', f]), '-filter_complex', [...filters, mix].join(';'), '-map', '[mix]', '-t', String(total), 'out/sound.wav');
run('-i', 'out/picture.mp4', '-i', 'out/sound.wav', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', 'out/thawdesk.mp4');
writeFileSync('out/chapters.json', JSON.stringify({ total, chapters }, null, 1));
console.log(`${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}`);
