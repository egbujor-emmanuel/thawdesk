// Runs the whole story on Stellar's public test network and writes every
// transaction to evidence/testnet.json. Needs no keys, no money and no Rust.
//
//   npm run prove
import { mkdir, writeFile } from 'node:fs/promises';
import {
  DAY, Desk, DeskError, FreezeSwitch, RefusedOnChain, TESTNET, acceptOffer, decodeOffer, encodeOffer, formatAmount, lookUp, parseAmount,
  pay, rehearse, setFrozen, signOffer, type Receipt, type Signer, type Terms,
} from '@thawdesk/client';

interface Step { step: string; result: 'done' | 'refused' | 'checked'; tx?: string; reason?: string }

const steps: Step[] = [];
const desk = new Desk(TESTNET);
const { chain } = desk;
const dollars = parseAmount;
const HOLD_SECONDS = 120;
const SHORT_FREEZE = 60;

function log(step: Step) {
  steps.push(step);
  console.log(`${step.result.padEnd(8)} ${step.step}${step.reason ? ` (${step.reason})` : ''}`);
}

async function done<T>(step: string, action: Promise<Receipt<T>>): Promise<T> {
  const { hash, value } = await action;
  log({ step, result: 'done', tx: hash });
  return value;
}

/** A refusal only counts if it happens for the expected reason. */
async function refused(step: string, expected: RegExp, action: () => Promise<unknown>) {
  const error = await action().then(() => null, (caught: unknown) => caught);
  if (!error) throw new Error(`"${step}" should have been refused`);
  if (!(error instanceof DeskError) || !expected.test(error.message)) {
    throw new Error(`"${step}" was refused for the wrong reason`, { cause: error });
  }
  log({ step, result: 'refused', reason: error.message, ...(error instanceof RefusedOnChain && { tx: error.hash }) });
}

async function holds(who: Signer, want: string, name: string) {
  const { holdings } = await lookUp(TESTNET, who.address);
  const got = formatAmount(holdings[0]?.balance ?? 0n);
  if (got !== want) throw new Error(`${name} should hold ${want} but holds ${got}`);
  log({ step: `${name} holds ${want}`, result: 'checked' });
}

const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const now = () => Math.floor(Date.now() / 1000);

async function run() {
  const r = await rehearse(chain, dollars('80000'));
  log({ step: 'Test company, shop and token created', result: 'done', tx: r.setup.hash });
  const terms = (amount: string, seconds: number): Terms => ({
    amount: dollars(amount), until: now() + seconds, latest: now() + DAY, claimant: r.claimant.address, decider: r.decider.address,
  });
  const statement = 'Only order 1182, for $50, is in dispute.';

  await refused('Shop opens a case while nothing is frozen', /not frozen/, () => desk.open(r.holder, r.token, statement));
  await done('Company freezes the shop', setFrozen(chain, r.company, r.token, r.holder.address, true));
  await refused('Shop pays a supplier 1,000', /frozen/, () => pay(chain, r.holder, r.supplier.address, r.asset, dollars('1000')));
  const first = await done('Shop opens a case', desk.open(r.holder, r.token, statement));

  const offer = await signOffer(desk, r.holder, first, statement, terms('50', HOLD_SECONDS));
  const link = encodeOffer(offer);
  log({ step: `Shop signs an offer, ${link.length} characters long as a link`, result: 'checked' });
  await refused('Someone else accepts the offer', /signature/, () => acceptOffer(desk, r.supplier, decodeOffer(link)));
  const greedy = { ...offer, terms: { ...offer.terms, amount: dollars('5000') } };
  await refused('Company accepts after changing 50 to 5,000', /signature/, () => acceptOffer(desk, r.company, greedy));
  const vault = await done('Company accepts the offer: 50 held, 79,950 free', acceptOffer(desk, r.company, decodeOffer(link)));
  await holds(r.holder, '79,950', 'Shop');
  await done('Shop pays a supplier 1,000', pay(chain, r.holder, r.supplier.address, r.asset, dollars('1000')));

  await done('Company freezes the supplier', setFrozen(chain, r.company, r.token, r.supplier.address, true));
  const second = await done('Supplier opens a case', desk.open(r.supplier, r.token, 'One refund is in dispute.'));
  const other = await signOffer(desk, r.supplier, second, 'One refund is in dispute.', terms('10', 3_600));
  const otherVault = await done('Company accepts: 10 held in a separate vault', acceptOffer(desk, r.company, other));
  if (vault === otherVault) throw new Error('Two cases share a vault');

  await refused('Someone releases the 50 early', /not passed/, () => desk.release(r.claimant, first));
  await done("Company freezes the shop's vault", setFrozen(chain, r.company, r.token, vault, true));
  await done("Decider rules on the supplier's case: 4 to the claimant, 6 back", desk.rule(r.decider, second, dollars('4'), 'Partly owed.'));
  await holds(r.claimant, '4', 'Claimant');
  await holds(r.supplier, '996', 'Supplier');

  await wait(Math.max(0, offer.terms.until + 8 - now()));
  await refused("Release from the shop's frozen vault", /is frozen/, () => desk.release(r.claimant, first));
  await done("Company unfreezes the shop's vault", setFrozen(chain, r.company, r.token, vault, false));
  await done('Someone else sends the 50 back to the shop', desk.release(r.claimant, first));
  await refused('Release a second time', /moved on/, () => desk.release(r.claimant, first));
  await holds(r.holder, '79,000', 'Shop');

  const { made: timed, receipt } = await FreezeSwitch.create(chain, r.company, r.token, 30 * DAY);
  log({ step: 'Company creates a freeze switch with a 30-day limit', result: 'done', tx: receipt.hash });
  await done('Company hands its freeze button to the switch', timed.adopt(r.company, r.token));
  await refused('Company uses its old button', /signature/, () => setFrozen(chain, r.company, r.token, r.holder.address, true));
  await refused('Company freezes for 31 days', /limit/, () => timed.freeze(r.company, r.holder.address, now() + 31 * DAY, 'Too long.'));
  const end = now() + SHORT_FREEZE;
  await done('Company freezes the shop for one minute, with a reason', timed.freeze(r.company, r.holder.address, end, 'Checking a report.'));
  await refused('Someone lifts that freeze early', /not reached/, () => timed.expire(r.claimant, r.holder.address));

  await done('Company freezes the supplier for a day', timed.freeze(r.company, r.supplier.address, now() + DAY, 'A second refund.'));
  const third = await done('Supplier opens a case', desk.open(r.supplier, r.token, 'A second refund is in dispute.'));
  const last = await signOffer(desk, r.supplier, third, 'A second refund is in dispute.', terms('6', 3_600));
  await done('Company accepts through the switch, still with one signature', acceptOffer(desk, r.company, last));
  await holds(r.supplier, '990', 'Supplier');
  await done('Company gives the 6 back early', timed.dropClaim(r.company, desk.contract, third));
  await holds(r.supplier, '996', 'Supplier');

  await wait(Math.max(0, end + 8 - now()));
  await done('Someone else ends the forgotten freeze', timed.expire(r.claimant, r.holder.address));
  await done('Shop pays a supplier 1,000 again', pay(chain, r.holder, r.supplier.address, r.asset, dollars('1000')));

  const cases = await Promise.all([first, second, third].map(async (id) => {
    const { status, outcome } = await desk.case(id);
    return { id, outcome: `${status}, ${outcome}` };
  }));
  return { token: r.token, deskCode: await chain.codeOf(desk.contract), switches: [timed.contract], cases, vaults: [vault, otherVault] };
}

const ranAt = new Date().toISOString();
const outcome = await run().catch((error: unknown) => {
  console.error(error);
  console.error(`\nFailed after ${steps.length} steps. The last saved run was left as it is.`);
  process.exit(1);
});
await mkdir('evidence', { recursive: true });
const report = { ranAt, network: 'testnet', desk: TESTNET.desk, passed: true, ...outcome, explorer: 'https://stellar.expert/explorer/testnet/tx/', steps };
await writeFile('evidence/testnet.json', `${JSON.stringify(report, null, 2)}\n`);
console.log(`\nPassed. ${steps.length} steps, saved to evidence/testnet.json`);
