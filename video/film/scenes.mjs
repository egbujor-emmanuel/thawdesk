// Every scene of the film. `node scenes.mjs s05 s06` films only those.
import { readFileSync } from 'node:fs';
import { openBrowser, record } from './recorder.mjs';

const SITE = process.env.SITE ?? 'https://thawdesk.vercel.app';
const FILM = 'http://localhost:5400';
const NAME = 'thawdesk.vercel.app';
/** An exchange's account, listed under its name in Stellar's public directory. */
const REAL_ADDRESS = 'GAQZU7Y7GB3E4XOA3ZXEZDOTIEIWQRYOAIVJ6STY2YTUQAGZL3GYJCXG';
const cast = JSON.parse(readFileSync(`${import.meta.dirname}/cast.json`, 'utf8'));
const people = (...cases) => ({ 'thawdesk:test-people': JSON.stringify(cases.map((c) => c.keys)) });

const film = (id, name, lines) => () => record(id, { bar: false, lines }, async (rec) => {
  await rec.page.goto(FILM);
  await rec.page.waitForFunction(() => window.film);
  await rec.page.evaluate(([n, c]) => window.film.load(n, c), [name, rec.cues]);
  await rec.page.evaluate(() => { window.__film.stop(); window.film.play(); });
});

const button = (page, name) => page.getByRole('button', { name });
const heading = (page, text) => page.getByRole('heading', { level: 1 }).filter({ hasText: text }).waitFor();

async function toRefusal({ page }) {
  await page.goto(`${SITE}/try`);
  await button(page, 'Freeze the shop').click();
  await button(page, 'Pay a supplier 1,000').click();
  await heading(page, 'refused the payment');
  await page.waitForTimeout(2500);
}
async function toOffer(rec) {
  await toRefusal(rec);
  await rec.page.getByLabel('What happened').fill('Order 1182 never arrived.');
  await button(rec.page, 'Sign the offer as the shop').click();
  await heading(rec.page, 'has signed its offer');
  await rec.page.waitForTimeout(1500);
}

const scenes = {
  s01: film('s01', 'problem', ['s01', 's02']),
  s03: film('s03', 'choice', ['s03', 's04']),
  s12: film('s12', 'verify', ['s12']),
  s13: film('s13', 'end', ['s13']),

  s05: () => record('s05', { extra: 0.6 }, async (rec) => {
    const { page } = rec;
    await toRefusal(rec);
    const [amount, why] = [page.getByLabel('Amount in dispute'), page.getByLabel('What happened')];
    await amount.fill(''); await why.fill(''); await why.blur();
    rec.where(`${NAME}/try`, 'The shop');
    await rec.point(page.getByRole('heading', { level: 1 }), { dx: 0.35, seconds: 0.7 });
    await rec.until(rec.at('contract') - 0.2);
    await rec.point(page.locator('.log li').nth(1), { dx: 0.4 });
    await rec.until(rec.at('say') - 0.3);
    await rec.click(amount, { dx: 0.15, seconds: 0.45 });
    await rec.type(amount, '50', 6);
    await rec.until(rec.at('why') - 0.45);
    await rec.click(why, { dx: 0.2, dy: 0.4, seconds: 0.3 });
    await rec.type(why, 'Order 1182 never arrived.', 34);
    await rec.click(button(page, 'Sign the offer as the shop'), { seconds: 0.35 });
    await rec.meanwhile(() => heading(page, 'has signed its offer'));
    await rec.until(Math.max(rec.now() + 0.5, rec.at('link') - 0.5));
    await rec.click(button(page, 'Copy the link'), { seconds: 0.45 });
  }),

  s06: () => record('s06', { extra: 1.4 }, async (rec) => {
    const { page } = rec;
    await toOffer(rec);
    const field = page.getByLabel('Change what the shop signed to');
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await page.waitForTimeout(400);
    rec.where(`${NAME}/try`, 'The company, cheating');
    await rec.click(field, { dx: 0.15, seconds: 0.7 });
    await rec.until(rec.at('five') - 0.1);
    await rec.type(field, '5,000', 7);
    await rec.until(rec.at('we') - 0.3);
    await rec.click(button(page, 'Send the changed deal'), { seconds: 0.4 });
    const refused = page.getByRole('link', { name: /Refused: company tried/ });
    await rec.meanwhile(() => refused.waitFor());
    rec.sound('stamp');
    await rec.point(refused, { dx: 0.3, seconds: 0.45 });
    await rec.until(rec.at('and') - 0.35);
    await refused.evaluate((a) => a.removeAttribute('target'));
    const hash = (await refused.getAttribute('href')).split('/').at(-1);
    await rec.click(refused, { dx: 0.3, seconds: 0.1, leaves: true });
    const failed = page.getByText('Failed', { exact: false }).first();
    await rec.meanwhile(async () => { await page.waitForURL(/stellar\.expert/); await failed.waitFor(); await page.waitForTimeout(2500); });
    rec.where(`stellar.expert/explorer/testnet/tx/${hash.slice(0, 16)}…`, 'Stellar\'s public record');
    // The explorer opens notes on hover, which would cover the word.
    await page.mouse.move(5, 850);
    await rec.point(failed, { dx: 0.5, dy: 0.9, seconds: 0.5, hover: false });
  }),

  s07: () => record('s07', { storage: people(cast.offered), extra: 0.8 }, async (rec) => {
    const { page } = rec;
    await page.goto(`${SITE}/offer#${cast.offered.link}`);
    const accept = button(page, 'Accept as your test company');
    await accept.waitFor();
    await page.waitForTimeout(2500);
    rec.where(`${NAME}/offer`, 'The company');
    await rec.until(rec.at('amount') - 0.5);
    await rec.point(page.getByRole('heading', { level: 1 }), { dx: 0.18 });
    await rec.until(rec.at('reason') - 0.4);
    await rec.point(page.locator('blockquote'), { dx: 0.4, seconds: 0.4 });
    await rec.until(rec.at('dates') - 0.45);
    await rec.point(page.getByText('Held until'), { dx: 0.9, seconds: 0.4 });
    await rec.until(rec.at('already') - 0.2);
    if ((await accept.boundingBox()).y > 720) await rec.scroll(330, 0.5);
    await rec.point(page.getByText('We ran this deal'), { dx: 0.4, seconds: 0.4 });
    await rec.until(rec.at('sign') - 0.35);
    await rec.click(accept, { seconds: 0.4 });
    await rec.meanwhile(() => heading(page, 'Done.'));
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    rec.sound('riser', rec.now() - 0.1);
    await rec.until(rec.at('unfreezes') - 0.1);
    await label(page, 'left', 'Account unfrozen, 79,950 free to spend');
    await rec.until(rec.at('fifty') - 0.35);
    await label(page, 'right', '50 moved to this case\'s own contract');
  }),

  s08: () => record('s08', { extra: 1.1 }, async (rec) => {
    const { page } = rec;
    await toOffer(rec);
    await button(page, 'Accept as the company').click();
    await heading(page, '50 is held');
    await page.waitForTimeout(2500);
    rec.where(`${NAME}/try`, 'The shop');
    await rec.click(button(page, 'Pay the supplier 1,000'), { seconds: 0.6 });
    const paid = page.getByRole('link', { name: 'Shop paid a supplier 1,000' });
    await rec.meanwhile(() => paid.waitFor());
    rec.sound('pop');
    await rec.point(paid, { seconds: 0.5 });
  }),

  s09: () => record('s09', { storage: people(cast.offered), extra: 1.2 }, async (rec) => {
    const { page } = rec;
    await page.goto(`${SITE}/cases`);
    const field = page.getByLabel('Your public address');
    await field.waitFor();
    await page.waitForTimeout(1500);
    rec.where(`${NAME}/cases`, 'The customer');
    await rec.until(rec.at('paste') - 0.5);
    await rec.click(field, { dx: 0.2, seconds: 0.45 });
    await field.fill(cast.held.claimant);
    rec.sound('key');
    await rec.until(rec.at('and') - 0.35);
    await rec.click(button(page, 'Find cases'), { seconds: 0.35 });
    const row = page.locator('.cases a').first();
    await rec.meanwhile(() => row.waitFor());
    await rec.until(rec.at('case') + 0.7);
    await rec.click(row, { dx: 0.3, seconds: 0.4 });
    await rec.meanwhile(async () => { await heading(page, 'is held'); await page.locator('.proof .log').waitFor(); await page.waitForTimeout(1800); });
    rec.where(`${NAME}/case/${cast.held.caseId.slice(0, 16)}…`, 'The customer');
    await rec.point(page.getByRole('heading', { level: 1 }), { dx: 0.12, seconds: 0.45 });
    await rec.until(rec.at('while') - 0.1);
    await rec.point(page.getByText('Anyone can send it back after'), { dx: 0.9, seconds: 0.45 });
  }),

  s10: () => record('s10', { storage: people(cast.held, cast.expired), extra: 1.6 }, async (rec) => {
    const { page } = rec;
    await page.goto(`${SITE}/case/${cast.held.caseId}`);
    const act = button(page, 'Act as your test decider');
    await act.waitFor();
    await page.waitForTimeout(2000);
    await act.scrollIntoViewIfNeeded();
    await act.click();
    const [amount, why] = [page.getByLabel('Pay the claimant'), page.getByLabel('Why this split')];
    await amount.waitFor();
    await amount.evaluate((e) => window.scrollTo({ top: scrollY + e.getBoundingClientRect().top - 260, behavior: 'instant' }));
    await page.waitForTimeout(400);
    rec.where(`${NAME}/case/${cast.held.caseId.slice(0, 16)}…`, 'The decider');
    await rec.until(rec.at('split') - 0.5);
    await rec.click(amount, { dx: 0.1, seconds: 0.4 });
    await rec.type(amount, '20', 6);
    await rec.until(rec.at('and') - 0.35);
    await rec.click(why, { dx: 0.15, dy: 0.4, seconds: 0.35 });
    await rec.type(why, 'Half the order arrived.', 34);
    await rec.click(button(page, 'Rule on the dispute'), { seconds: 0.3 });
    await rec.meanwhile(() => heading(page, 'The decider gave'));
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    rec.sound('stamp');
    await rec.point(page.getByRole('heading', { level: 1 }), { dx: 0.3, seconds: 0.5 });
    await rec.until(Math.max(rec.now() + 0.5, rec.at('if', 2) + 0.2));
    const back = button(page, 'Send the held money back');
    await rec.meanwhile(async () => { await page.goto(`${SITE}/case/${cast.expired.caseId}`); await back.waitFor(); await page.waitForTimeout(2000); });
    rec.where(`${NAME}/case/${cast.expired.caseId.slice(0, 16)}…`, 'Anyone');
    await back.evaluate((e) => window.scrollTo({ top: scrollY + e.getBoundingClientRect().top - 520, behavior: 'instant' }));
    await rec.until(rec.at('anyone') - 0.3);
    await rec.click(back, { seconds: 0.5 });
    await rec.meanwhile(() => heading(page, 'went back to the holder'));
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    rec.sound('pop');
    await rec.point(page.getByRole('heading', { level: 1 }), { dx: 0.3, seconds: 0.5 });
  }),

  s11: () => record('s11', { extra: 0.6 }, async (rec) => {
    const { page } = rec;
    await page.goto(SITE);
    const field = page.getByLabel('See who can freeze your money');
    await field.waitFor();
    await page.getByText('The block shows live data').waitFor();
    await page.waitForTimeout(6000);
    await page.evaluate(() => window.scrollTo({ top: 60, behavior: 'instant' }));
    rec.where(NAME, 'Anyone, on Stellar\'s live network');
    await rec.click(field, { dx: 0.2, seconds: 0.6 });
    await rec.until(rec.at('address') - 0.1);
    await field.fill(REAL_ADDRESS);
    rec.sound('key');
    await rec.click(button(page, 'Look up'), { seconds: 0.35 });
    const row = page.locator('.rows .row').first();
    await rec.meanwhile(async () => { await row.waitFor(); await page.waitForTimeout(1200); });
    await rec.until(rec.at('which') - 0.3);
    await rec.scroll(400, 0.7);
    await rec.until(rec.at('frozen') - 0.4);
    await rec.point(row, { dx: 0.25, seconds: 0.4 });
    await rec.until(rec.at('whom') - 0.3);
    await rec.point(row, { dx: 0.55 });
  }),
};

/** A drawn note over the ice, for the moment one transaction does two things. */
async function label(page, side, text) {
  await page.evaluate(([where, words]) => {
    const ice = document.querySelector('canvas').getBoundingClientRect();
    const note = document.createElement('div');
    note.textContent = words;
    note.style.cssText = `position:absolute;z-index:99;top:${ice.bottom + scrollY - 76}px;${where === 'left' ? `left:${ice.left}px;border-left` : `right:${innerWidth - ice.right}px;border-right`}:5px solid ${where === 'left' ? '#f2a516' : '#c2341d'};background:#fff;color:#0e3440;padding:14px 20px;font:600 22px/1.2 "Familjen Grotesk Variable",sans-serif`;
    document.body.append(note);
    note.animate([{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
  }, [side, text]);
}

const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : Object.keys(scenes);
// Scene 10 closes the case that scene 9 shows, so it waits for it.
const queue = [...names].sort((a, b) => Number(a === 's10') - Number(b === 's10'));
const done = {};
const worker = async () => {
  for (let name = queue.shift(); name; name = queue.shift()) {
    if (name === 's10') await done.s09;
    done[name] = scenes[name]().catch((e) => { console.log(`${name} FAILED: ${e.message.split('\n')[0]}`); process.exitCode = 1; });
    await done[name];
  }
};
const browser = await openBrowser();
await Promise.all(Array.from({ length: Number(process.env.WORKERS ?? 4) }, worker));
await browser.close();
