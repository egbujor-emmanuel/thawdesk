// Makes the three test cases the video films: one waiting for the company, one
// held for 30 days, and one whose time limit has passed. Test network only.
import { writeFile } from 'node:fs/promises';
import { DAY, Desk, TESTNET, acceptOffer, encodeOffer, parseAmount, rehearse, setFrozen, signOffer } from '@thawdesk/client';

const statement = 'Order 1182 never arrived. Everything else was delivered.';
const now = () => Math.floor(Date.now() / 1000);

async function scene(hold: number, accept: boolean) {
  const desk = new Desk(TESTNET);
  const r = await rehearse(desk.chain, parseAmount('80000'));
  await setFrozen(desk.chain, r.company, r.token, r.holder.address, true);
  const { value: caseId } = await desk.open(r.holder, r.token, statement);
  const offer = await signOffer(desk, r.holder, caseId, statement, {
    amount: parseAmount('50'), until: now() + hold, latest: now() + 2 * hold + DAY, claimant: r.claimant.address, decider: r.decider.address,
  });
  if (accept) await acceptOffer(desk, r.company, offer);
  return { keys: r.keys, caseId, link: encodeOffer(offer), claimant: r.claimant.address, decider: r.decider.address };
}

const [offered, held, expired] = await Promise.all([scene(30 * DAY, false), scene(30 * DAY, true), scene(60, true)]);
await writeFile('video/film/cast.json', JSON.stringify({ offered, held, expired }, null, 1));
console.log('Three cases ready.');
