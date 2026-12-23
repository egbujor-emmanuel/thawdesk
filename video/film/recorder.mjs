// Films a page one frame at a time. Waiting for the network is never filmed.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const HERE = import.meta.dirname.replaceAll('\\', '/');
export const FPS = 30;
export const LEAD = 0.35;
export const TAIL = 0.55;
const WIDE = 1600;
const TALL = 900;
const BAR = 50;
const SCALE = 1.2;

/** Extra silence put into the speech, so a picture has time to finish. */
export const PAUSES = { s04: { before: 'here', seconds: 1.3 } };
const plainWord = (w) => w.toLowerCase().replace(/[^a-z']/g, '');
export function shifted(id) {
  const words = JSON.parse(readFileSync(`${HERE}/voice/${id}.json`, 'utf8')).words;
  const pause = PAUSES[id];
  if (!pause) return { words, cut: null };
  const from = words.findIndex(({ w }) => plainWord(w) === pause.before);
  return { words: words.map((w, i) => (i < from ? w : { ...w, s: w.s + pause.seconds, e: w.e + pause.seconds })), cut: { at: (words[from - 1].e + words[from].s) / 2, seconds: pause.seconds } };
}

export const speech = (id) => shifted(id).words;
export const lengthOf = (id) => speech(id).at(-1).e;

let browser;
export async function openBrowser() {
  browser ??= await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--hide-scrollbars'] });
  return browser;
}

export async function record(id, { bar = true, storage = {}, extra = 0, lines = [id] }, act) {
  await openBrowser();
  const context = await browser.newContext({ viewport: { width: WIDE, height: bar ? TALL - BAR : TALL }, deviceScaleFactor: SCALE, locale: 'en-GB', permissions: ['clipboard-write', 'clipboard-read'] });
  await context.addInitScript({ path: `${HERE}/stage.js` });
  await context.addInitScript((all) => { for (const [k, v] of Object.entries(all)) if (location.hostname !== 'stellar.expert' && !localStorage.getItem(k)) localStorage.setItem(k, v); }, storage);
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);

  // Where each line of speech starts in this clip.
  let start = LEAD;
  const cues = {};
  for (const line of lines) {
    cues[line] = speech(line).map(({ w, s, e }) => ({ w, s: s + start, e: e + start }));
    start += lengthOf(line) + (line === lines.at(-1) ? TAIL : TAIL + LEAD);
  }
  const total = start + extra;

  mkdirSync(`${HERE}/clips`, { recursive: true });
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', `${HERE}/clips/${id}.mp4`], { stdio: ['pipe', 'inherit', 'inherit'] });
  const finished = new Promise((ok, no) => ffmpeg.on('close', (code) => (code === 0 ? ok() : no(new Error(`ffmpeg ended with ${code}`)))));

  let frames = 0;
  const cursor = { x: 1180, y: 620, press: 0, shown: bar };
  const sounds = [];
  const bars = [];
  const now = () => frames / FPS;
  const frame = async () => {
    if (cursor.press > 0) cursor.press = Math.min(1, cursor.press + 1 / 14);
    await page.evaluate(([ms, c]) => window.__film.step(ms, c), [1000 / FPS, cursor.shown ? { ...cursor } : null]);
    const picture = await page.screenshot({ type: 'jpeg', quality: 96, animations: 'allow', caret: 'initial' });
    if (!ffmpeg.stdin.write(picture)) await new Promise((r) => ffmpeg.stdin.once('drain', r));
    frames += 1;
  };
  const centre = async (target, dx = 0.5, dy = 0.5) => {
    const box = await target.boundingBox();
    if (!box) throw new Error(`${id}: nothing to point at`);
    return { x: box.x + box.width * dx, y: box.y + box.height * dy };
  };
  const smooth = (t) => t * t * (3 - 2 * t);

  const rec = {
    page, cues, now,
    at(word, nth = 1, line = lines[0]) {
      const plain = (w) => w.toLowerCase().replace(/[^a-z']/g, '');
      const hit = cues[line].filter(({ w }) => plain(w) === word)[nth - 1];
      if (!hit) throw new Error(`${id}: no "${word}" number ${nth}`);
      return hit.s;
    },
    /** What the address bar says from now on, and who is acting. */
    where(url, who) { bars.push({ from: now(), url, who }); },
    async until(time) { while (now() < time - 0.001) await frame(); },
    async point(target, { dx = 0.5, dy = 0.5, seconds = 0.5, hover = true } = {}) {
      const [from, to] = [{ x: cursor.x, y: cursor.y }, await centre(target, dx, dy)];
      const steps = Math.max(1, Math.round(seconds * FPS));
      for (let i = 1; i <= steps; i += 1) {
        const k = smooth(i / steps);
        cursor.x = from.x + (to.x - from.x) * k;
        cursor.y = from.y + (to.y - from.y) * k;
        if (hover) await page.mouse.move(cursor.x, cursor.y);
        await frame();
      }
    },
    async click(target, options) {
      await rec.point(target, options);
      cursor.press = 0.01;
      sounds.push({ at: now(), sound: 'click' });
      // Leaving the page would stop the filming, so then the press is shown first.
      if (options?.leaves) for (let i = 0; i < 6; i += 1) await frame();
      await target.click({ noWaitAfter: true, force: true });
      if (!options?.leaves) for (let i = 0; i < 5; i += 1) await frame();
    },
    async type(target, text, perSecond = 18) {
      let typed = '';
      let budget = 0;
      for (const letter of text) {
        typed += letter;
        await target.fill(typed);
        if (typed.length % 2) sounds.push({ at: now(), sound: 'key' });
        budget += FPS / perSecond;
        while (budget >= 1) { await frame(); budget -= 1; }
      }
    },
    async scroll(by, seconds = 0.6) {
      const from = await page.evaluate(() => scrollY);
      const steps = Math.round(seconds * FPS);
      for (let i = 1; i <= steps; i += 1) {
        await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), from + by * smooth(i / steps));
        await frame();
      }
    },
    /** Let the page live at normal speed, unfilmed, until something happens. */
    async meanwhile(wait) {
      cursor.press = 0;
      await page.evaluate(() => window.__film.go()).catch(() => undefined);
      await wait();
    },
    sound(name, at = now()) { sounds.push({ at, sound: name }); },
  };

  try {
    await act(rec);
    if (now() > total + 0.05) console.log(`${id}: ran ${(now() - total).toFixed(2)} s over`);
    await rec.until(total);
  } finally {
    ffmpeg.stdin.end();
    await finished.catch(() => undefined);
    await page.screenshot({ path: `${HERE}/clips/${id}-last.png` }).catch(() => undefined);
    await context.close();
  }
  await finished;
  writeFileSync(`${HERE}/clips/${id}.json`, JSON.stringify({ seconds: now(), lines: Object.fromEntries(lines.map((l) => [l, cues[l][0].s])), sounds, bars, bar }, null, 1));
  console.log(`${id}: ${now().toFixed(1)} s`);
}
