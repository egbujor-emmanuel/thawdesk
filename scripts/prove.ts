// Runs the whole story on Stellar's public test network and writes every
// transaction to evidence/testnet.json. Needs no keys, no money and no Rust.
//
//   npm run prove
import { mkdir, writeFile } from 'node:fs/promises';
import { Keypair, Operation, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import {
  DAY, Desk, DeskError, FreezeSwitch, RefusedOnChain, TESTNET, acceptOffer, casesFor, decodeOffer, encodeOffer, formatAmount, keySigner, lookUp, parseAmount,
  pay, prepareAcceptance, rehearse, setFrozen, signOffer, tryChangedTerms, type Receipt, type Signer, type Terms,
} from '@thawdesk/client';

interface Step { step: string; result: 'done' | 'refused' | 'checked'; tx?: string; call?: string; reason?: string }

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

/** `call` names what the transaction must contain. `npm run verify` reads the network to check it. */
async function done<T>(step: string, call: string, action: Promise<Receipt<T>>): Promise<T> {
  const { hash, value } = await action;
  log({ step, result: 'done', tx: hash, call });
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

async function finds(name: string, address: string, want: string[]) {
  const found = (await casesFor(desk, address)).cases.map(({ record }) => record.id);
  if (found.join() !== want.join()) throw new Error(`${name} should find ${want.length} cases but found ${found.length}`);
  log({ step: `${name} finds ${want.length === 1 ? 'its case' : `all ${want.length} cases`} without a link`, result: 'checked' });
}

const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const now = () => Math.floor(Date.now() / 1000);

async function run() {
  const r = await rehearse(chain, dollars('80000'));
  log({ step: 'Test company, shop and token created', result: 'done', tx: r.setup.hash, call: 'set_options' });
  const terms = (amount: string, seconds: number): Terms => ({
    amount: dollars(amount), until: now() + seconds, latest: now() + DAY, claimant: r.claimant.address, decider: r.decider.address,
  });
  const statement = 'Only order 1182, for $50, is in dispute.';

  await refused('Shop opens a case while nothing is frozen', /not frozen/, () => desk.open(r.holder, r.token, statement));
  await done('Company freezes the shop', 'token.set_authorized', setFrozen(chain, r.company, r.token, r.holder.address, true));
  await refused('Shop pays a supplier 1,000', /frozen/, () => pay(chain, r.holder, r.supplier.address, r.asset, dollars('1000')));
  const first = await done('Shop opens a case', 'desk.open', desk.open(r.holder, r.token, statement));

  const offer = await signOffer(desk, r.holder, first, statement, terms('50', HOLD_SECONDS));
  const link = encodeOffer(offer);
  log({ step: `Shop signs an offer, ${link.length} characters long as a link`, result: 'checked' });
  await refused('Someone else accepts the offer', /signature/, () => acceptOffer(desk, r.supplier, decodeOffer(link)));
  // Sent to the network on purpose, so that its refusal is public.
  const cheat = await tryChangedTerms(desk, r.company, offer, { amount: dollars('5000') });
  log({ step: 'Company accepts after changing 50 to 5,000', result: 'refused', tx: cheat.hash, call: 'desk.settle', reason: cheat.reason });
  const vault = await done('Company accepts the offer: 50 held, 79,950 free', 'desk.settle', acceptOffer(desk, r.company, decodeOffer(link)));
  await holds(r.holder, '79,950', 'Shop');
  await refused('Someone releases the 50 early', /not passed/, () => desk.release(r.claimant, first));
  await done('Shop pays a supplier 1,000', 'payment', pay(chain, r.holder, r.supplier.address, r.asset, dollars('1000')));

  await done('Company freezes the supplier', 'token.set_authorized', setFrozen(chain, r.company, r.token, r.supplier.address, true));
  const second = await done('Supplier opens a case', 'desk.open', desk.open(r.supplier, r.token, 'One refund is in dispute.'));
  const other = await signOffer(desk, r.supplier, second, 'One refund is in dispute.', terms('10', 3_600));
  const otherVault = await done('Company accepts: 10 held in a separate vault', 'desk.settle', acceptOffer(desk, r.company, other));
  if (vault === otherVault) throw new Error('Two cases share a vault');

  await done("Company freezes the shop's vault", 'token.set_authorized', setFrozen(chain, r.company, r.token, vault, true));
  await done("Decider rules on the supplier's case: 4 to the claimant, 6 back", 'desk.rule', desk.rule(r.decider, second, dollars('4'), 'Partly owed.'));
  await holds(r.claimant, '4', 'Claimant');
  await holds(r.supplier, '996', 'Supplier');

  await wait(Math.max(0, offer.terms.until + 8 - now()));
  await refused("Release from the shop's frozen vault", /is frozen/, () => desk.release(r.claimant, first));
  await done("Company unfreezes the shop's vault", 'token.set_authorized', setFrozen(chain, r.company, r.token, vault, false));
  await done('Someone else sends the 50 back to the shop', 'desk.release', desk.release(r.claimant, first));
  await refused('Release a second time', /moved on/, () => desk.release(r.claimant, first));
  await holds(r.holder, '79,000', 'Shop');

  const { made: timed, receipt } = await FreezeSwitch.create(chain, r.company, r.token, 30 * DAY);
  log({ step: 'Company creates a freeze switch with a 30-day limit', result: 'done', tx: receipt.hash, call: 'create' });
  await done('Company hands its freeze button to the switch', 'token.set_admin', timed.adopt(r.company, r.token));
  await refused('Company uses its old button', /signature/, () => setFrozen(chain, r.company, r.token, r.holder.address, true));
  await done('Company issues 1 more token through the switch', 'switch.mint', timed.mint(r.company, r.supplier.address, dollars('1')));
  await refused('Company freezes for 31 days', /limit/, () => timed.freeze(r.company, r.holder.address, now() + 31 * DAY, 'Too long.'));
  const end = now() + SHORT_FREEZE;
  await done('Company freezes the shop for one minute, with a reason', 'switch.freeze', timed.freeze(r.company, r.holder.address, end, 'Checking a report.'));
  await refused('Someone lifts that freeze early', /not reached/, () => timed.expire(r.claimant, r.holder.address));

  await done('Company freezes the supplier for a day', 'switch.freeze', timed.freeze(r.company, r.supplier.address, now() + DAY, 'A second refund.'));
  const third = await done('Supplier opens a case', 'desk.open', desk.open(r.supplier, r.token, 'A second refund is in dispute.'));
  const last = await signOffer(desk, r.supplier, third, 'A second refund is in dispute.', terms('6', 3_600));
  const colleague = Keypair.random();
  await done('Company starts to require two signatures', 'set_options', chain.classic(r.company, [
    Operation.setOptions({ signer: { ed25519PublicKey: colleague.publicKey(), weight: 1 }, medThreshold: 2 }),
  ], [r.company]));
  await refused('Company accepts with only one of them', /enough signatures/, () => acceptOffer(desk, r.company, last));
  const draft = TransactionBuilder.fromXdr(await prepareAcceptance(desk, r.company.address, last), TESTNET.passphrase) as Transaction;
  await r.company.signTransaction(draft);
  draft.sign(colleague);
  await done('Company accepts through the switch, signed by two people', 'switch.accept', chain.submit(draft.toXdr()));
  await done('Company goes back to one signature', 'set_options', chain.classic(r.company, [Operation.setOptions({ medThreshold: 0 })], [r.company]));
  await holds(r.supplier, '991', 'Supplier');
  await done('Company gives the 6 back early', 'switch.drop_claim', timed.dropClaim(r.company, desk.contract, third));
  await holds(r.supplier, '997', 'Supplier');

  await wait(Math.max(0, end + 8 - now()));
  await done('Someone else ends the forgotten freeze', 'switch.expire', timed.expire(r.claimant, r.holder.address));
  await done('Shop pays a supplier 1,000 again', 'payment', pay(chain, r.holder, r.supplier.address, r.asset, dollars('1000')));

  // The last step a company can take: give up the built-in freeze for good.
  const manager = keySigner(Keypair.random(), TESTNET.passphrase);
  await chain.classic(r.company, [Operation.createAccount({ destination: manager.address, startingBalance: '20' })], [r.company]);
  await done('Company moves its role to a new account', 'switch.change_company', timed.changeCompany(r.company, manager));
  await done('Company locks its issuing account', 'set_options', chain.classic(r.company, [Operation.setOptions({ masterWeight: 0 })], [r.company]));
  await refused("Company uses Stellar's built-in freeze", /enough signatures/, () => chain.classic(r.company, [
    Operation.setTrustLineFlags({ trustor: r.holder.address, asset: r.asset, flags: { authorized: false } }),
  ], [r.company]));
  await done('Company still issues its token, from the new account', 'switch.mint', timed.mint(manager, r.supplier.address, dollars('1')));
  await done('Company still freezes, with an end date', 'switch.freeze', timed.freeze(manager, r.holder.address, now() + DAY, 'A new report.'));

  await finds('Company, from its new account', manager.address, [third, second, first]);
  await finds('Company, from its locked issuing account', r.company.address, [third, second, first]);
  await finds('Claimant', r.claimant.address, [third, second, first]);
  await finds('Shop', r.holder.address, [first]);

  const cases = await Promise.all([first, second, third].map(async (id) => {
    const [{ status, outcome }, deal] = await Promise.all([desk.case(id), desk.deal(id)]);
    return { id, inDispute: formatAmount(deal!.terms.amount), outcome: `${status}, ${outcome}` };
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
