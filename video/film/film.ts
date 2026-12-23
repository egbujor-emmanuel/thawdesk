import '@fontsource-variable/familjen-grotesk';
import gsap from 'gsap';
import { IceScene, type BlockState } from '../../apps/web/src/ice/scene.ts';
import market from '../../evidence/mainnet-summary.json';

type At = (line: string, word: string, nth?: number) => number;
const stage = document.querySelector<HTMLElement>('#stage')!;
const DISPUTED = 50 / 80_000;

const icon = (body: string) => `<svg viewBox="0 0 100 100" fill="none" stroke="#0e3440" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
const PEOPLE = [
  ['The shop', 'its money is frozen', icon('<path fill="#f2a516" d="M14 40h72v44H14z"/><path fill="#fff" d="M10 40 20 16h60l10 24z"/><path d="M30 16l-4 24M50 16v24M70 16l4 24M58 84V58h16v26"/>')],
  ['The company', 'it issued the coin', icon('<circle cx="50" cy="50" r="37" fill="#a9cbd8"/><path d="M50 26v48M62 36c-4-6-24-6-24 4 0 12 25 7 25 20 0 11-22 11-27 3"/>')],
  ['The customer', 'disputes the fifty', icon('<circle cx="50" cy="32" r="17" fill="#fff"/><path fill="#c2341d" d="M16 86c0-22 14-32 34-32s34 10 34 32z"/>')],
  ['The decider', 'both sides chose them', icon('<path d="M50 14v70M30 84h40M18 28h64"/><path fill="#fff" d="M18 28 6 56h24zM82 28 70 56h24z"/>')],
] as const;

async function block(state: BlockState, top = 250) {
  const box = document.createElement('div');
  box.className = 'block';
  box.style.top = `${top}px`;
  const canvas = document.createElement('canvas');
  box.append(canvas);
  stage.append(box);
  await document.fonts.load('600 40px "Familjen Grotesk Variable"');
  const ice = new IceScene(canvas);
  ice.resize(1400, 330);
  ice.show(state, false);
  ice.point(0.35, 0.2);
  return { box, ice };
}

function add(html: string): HTMLElement {
  stage.insertAdjacentHTML('beforeend', html);
  return stage.lastElementChild as HTMLElement;
}
const rise = { opacity: 0, y: 26 };
const FULL = { amount: '80,000 dollars', disputedShare: DISPUTED } as const;

/** A label tied to the thin red line at the right edge of the block. */
const callout = () => add(`<div class="abs" style="left:1140px;top:120px;width:360px;text-align:right"><span class="big red">50</span><br><span class="small">in dispute, drawn to scale</span></div>`);
const pointer = () => add('<div class="abs" style="left:1497px;top:215px;width:4px;height:365px;background:#c2341d;transform-origin:top"></div>');

const scenes: Record<string, (at: At, tl: gsap.core.Timeline) => Promise<void>> = {
  async problem(at, tl) {
    const { box, ice } = await block({ ...FULL, ice: 'none' });
    const title = add('<div class="abs big" style="left:100px;top:150px">A shop\'s balance</div>');
    const fifty = callout();
    const line = pointer();
    const all = add('<div class="abs" style="left:100px;top:606px;width:1400px;height:26px;border:4px solid #0e3440;border-top:0;transform-origin:left"></div>');
    const allText = add('<div class="abs big" style="left:100px;top:650px;width:1400px;text-align:center">All 80,000 is frozen</div>');
    tl.from(title, { ...rise, duration: 0.6, ease: 'power3.out' }, 0.2)
      .from(box, { clipPath: 'inset(0 100% 0 0)', duration: 1.5, ease: 'power3.inOut' }, at('s01', 'holds') - 0.2)
      .from(line, { scaleY: 0, duration: 0.5, ease: 'power3.out' }, at('s01', 'disputes'))
      .from(fifty, { ...rise, duration: 0.5, ease: 'power3.out' }, at('s01', 'fifty') - 0.15)
      .call(() => ice.show({ ...FULL, ice: 'all' }, true), [], at('s01', 'freezes'))
      .to(fifty, { scale: 1.18, transformOrigin: 'right center', duration: 0.25, yoyo: true, repeat: 1 }, at('s01', 'fifty', 2))
      .from(all, { scaleX: 0, duration: 0.7, ease: 'power3.inOut' }, at('s01', 'all') - 0.1)
      .from(allText, { ...rise, duration: 0.5, ease: 'power3.out' }, at('s01', 'eighty', 2) - 0.1);
    // Three payments leave the frozen balance, stop, and come back.
    const start = at('s02', 'rent') - 0.45;
    tl.to([title, fifty, line, all, allText], { opacity: 0, duration: 0.35 }, start).to(box, { y: -130, duration: 0.6, ease: 'power2.inOut' }, start);
    (['Rent', 'Wages', 'Suppliers'] as const).forEach((name, i) => {
      const pay = add(`<div class="pay" style="left:${140 + i * 480}px;top:470px">${name}<b>${name} bounced</b></div>`);
      const go = at('s02', name.toLowerCase());
      tl.from(pay, { opacity: 0, y: -70, duration: 0.3, ease: 'power2.out' }, go - 0.1)
        .to(pay, { y: 170, duration: 0.45, ease: 'power2.out' }, go + 0.15)
        .to(pay, { y: 60, duration: 0.5, ease: 'back.out(1.6)' }, at('s02', 'every') + i * 0.12)
        .to(pay.querySelector('b'), { opacity: 1, duration: 0.15 }, at('s02', 'every') + 0.15 + i * 0.12);
    });
  },

  async choice(at, tl) {
    const title = add('<div class="abs big" style="left:0;top:210px;width:1600px;text-align:center">The company\'s freeze switch</div>');
    const rail = add('<div class="rail"><div class="knob"></div></div>');
    const knob = rail.querySelector('.knob')!;
    const all = add('<div class="stop" style="left:95px">Freeze everything</div>');
    const none = add('<div class="stop" style="left:1085px">Freeze nothing</div>');
    const count = add(`<div class="full" style="display:grid;place-content:center;text-align:center;opacity:0"><div style="font-size:210px;font-weight:600;letter-spacing:-.03em;line-height:1;font-variant-numeric:tabular-nums" id="n">0</div><div style="font-size:40px;margin-top:18px">tokens on Stellar's live network have a frozen balance</div><div class="small" style="margin-top:14px">Counted across all ${market.assets.toLocaleString('en-US')} tokens on 23 December 2026</div></div>`);
    const n = { v: 0 };
    tl.from(title, { ...rise, duration: 0.5, ease: 'power3.out' }, 0.1)
      .from(rail, { opacity: 0, scaleX: 0.7, duration: 0.6, ease: 'power3.out' }, 0.25)
      .from([all, none], { ...rise, duration: 0.5, stagger: 0.12, ease: 'power3.out' }, at('s03', 'button') - 0.2)
      .to(all, { color: '#a32a16', duration: 0.2 }, at('s03', 'whole'))
      .to(knob, { x: 990, duration: 0.55, ease: 'power3.inOut' }, at('s03', 'or') - 0.1)
      .to(all, { color: '#0e3440', duration: 0.2 }, at('s03', 'or')).to(none, { color: '#a32a16', duration: 0.2 }, at('s03', 'none'))
      .to([title, rail, all, none], { opacity: 0, duration: 0.35 }, at('s03', 'thousands') - 0.4)
      .to(count, { opacity: 1, duration: 0.35 }, at('s03', 'thousands') - 0.1)
      .to(n, { v: market.assetsWithFrozenBalances, duration: 1.3, ease: 'power2.out', onUpdate: () => { count.querySelector('#n')!.textContent = Math.round(n.v).toLocaleString('en-US'); } }, at('s03', 'thousands') - 0.1);
    // The third position, then the ice breaks up to the red line.
    const t = at('s04', 'thawdesk');
    const mid = add('<div class="stop" style="left:590px;opacity:0">Hold only the part<br>in dispute</div>');
    tl.to(count, { opacity: 0, duration: 0.3 }, t - 0.55)
      .to([rail, all, none], { opacity: 1, duration: 0.35 }, t - 0.25).set([all, none], { color: '#47636d' }, t - 0.3)
      .to(knob, { x: 500, backgroundColor: '#c2341d', duration: 0.7, ease: 'back.out(1.5)' }, at('s04', 'third') - 0.1)
      .to(mid, { opacity: 1, duration: 0.35 }, at('s04', 'choice') - 0.1)
      .to([rail, all, none, mid], { opacity: 0, duration: 0.3 }, at('s04', 'hold') - 0.35);
    const { box, ice } = await block({ ...FULL, ice: 'all' });
    const fifty = callout();
    const line = pointer();
    const free = add('<div class="abs big" style="left:100px;top:640px">79,950 free</div>');
    tl.from(box, { opacity: 0, duration: 0.35 }, at('s04', 'hold') - 0.3)
      .from([line, fifty], { opacity: 0, duration: 0.3 }, at('s04', 'fifty') - 0.2)
      .call(() => ice.show({ amount: '79,950 dollars', disputedShare: DISPUTED, ice: 'disputed' }, true), [], at('s04', 'free') - 0.15)
      .from(free, { ...rise, duration: 0.4, ease: 'power3.out' }, at('s04', 'rest'))
      .to([box, line, fifty, free], { opacity: 0, duration: 0.3 }, at('s04', 'here') - 0.35);
    const who = PEOPLE.map(([name, what, svg], i) => add(`<div class="who" style="left:${110 + i * 360}px">${svg}<strong>${name}</strong><span>${what}</span></div>`));
    const brand = add('<div class="abs brand" style="left:110px;top:120px;font-size:72px;gap:22px"><img src="/icon.svg" style="width:76px" alt="">Thawdesk</div>');
    tl.from(brand, { opacity: 0, duration: 0.4 }, at('s04', 'here') - 0.1)
      .from(who, { opacity: 0, y: 40, duration: 0.5, stagger: 0.2, ease: 'power3.out' }, at('s04', 'how') - 0.05);
  },

  async verify(at, tl) {
    const log = (await (await fetch('/verify.txt')).text()).trimEnd().split('\n').map((l) => l.replace(/\s+$/, '').slice(0, 98));
    const colour = (l: string) => l.replace(/^ok /, '<i>ok </i>').replace(/^(Everything checked\.)/, '<em>$1</em>');
    const box = add('<div class="term"><div id="c"></div><div style="overflow:hidden;height:640px;margin-top:14px"><div id="l"></div></div></div>');
    const [cmd, lines] = [box.querySelector('#c')!, box.querySelector<HTMLElement>('#l')!];
    const typed = { n: 0 };
    const shown = { n: 0 };
    const text = '> npm run verify';
    tl.to(typed, { n: text.length, duration: 0.9, ease: 'none', onUpdate: () => { cmd.textContent = text.slice(0, Math.round(typed.n)); } }, 0.2)
      .to(shown, { n: log.length, duration: at('s12', 'every') - at('s12', 'script'), ease: 'none', onUpdate: () => {
        const k = Math.round(shown.n);
        lines.innerHTML = log.slice(0, k).map(colour).join('\n');
        lines.style.transform = `translateY(${-Math.max(0, k - 15) * 40.5}px)`;
      } }, at('s12', 'script'));
  },

  async end(at, tl) {
    const brand = add('<div class="abs brand" style="left:150px;top:210px"><img src="/icon.svg" alt="">Thawdesk</div>');
    const what = add('<div class="abs big" style="left:150px;top:410px;width:1200px">Free a frozen balance,<br>except the part in dispute</div>');
    const url = add('<div class="abs" style="left:150px;top:610px;font-size:46px;font-weight:600">thawdesk.vercel.app/try</div>');
    const code = add('<div class="abs small" style="left:150px;top:685px;font-size:30px">github.com/egbujor-emmanuel/thawdesk<br>Runs on Stellar\'s test network</div>');
    const bar = add('<div class="abs" style="right:0;top:0;width:26px;height:900px;background:#c2341d;transform-origin:top"></div>');
    tl.from(bar, { scaleY: 0, duration: 0.8, ease: 'power3.inOut' }, 0.05)
      .from(url, { ...rise, duration: 0.5, ease: 'power3.out' }, at('s13', 'try'))
      .from(code, { ...rise, duration: 0.5, ease: 'power3.out' }, at('s13', 'test'))
      .from(brand, { ...rise, duration: 0.6, ease: 'power3.out' }, at('s13', 'thawdesk') - 0.15)
      .from(what, { ...rise, duration: 0.6, ease: 'power3.out' }, at('s13', 'free') - 0.1);
  },
};

declare global { interface Window { film: { load(name: string, cues: Record<string, { w: string; s: number }[]>): Promise<void>; play(): void } } }
let timeline: gsap.core.Timeline;
window.film = {
  async load(name, cues) {
    const plain = (w: string) => w.toLowerCase().replace(/[^a-z']/g, '');
    const at: At = (line, word, nth = 1) => {
      const hit = cues[line]!.filter((c) => plain(c.w) === word)[nth - 1];
      if (!hit) throw new Error(`no "${word}" in ${line}`);
      return hit.s;
    };
    timeline = gsap.timeline({ paused: true });
    await scenes[name]!(at, timeline);
  },
  play: () => { timeline.play(0); },
};
