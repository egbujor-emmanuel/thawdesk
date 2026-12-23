// Sets up cases on a token whose company uses freezes that must end, for the
// browser test of the case page. Test-network accounts only.
import { Asset } from '@stellar/stellar-sdk';
import { DAY, Desk, FreezeSwitch, TESTNET, acceptOffer, keySigner, setFrozen, signOffer } from '@thawdesk/client';
import { people } from './people.ts';

const now = () => Math.floor(Date.now() / 1000);

/** One open case behind a freeze that ends in `seconds`. */
export async function openCase(seconds: number) {
  const who = await people();
  const desk = new Desk(TESTNET);
  const [company, holder] = [keySigner(who.company, TESTNET.passphrase), keySigner(who.holder, TESTNET.passphrase)];
  const token = new Asset('TESTUSD', company.address).contractId(TESTNET.passphrase);
  await setFrozen(desk.chain, company, token, holder.address, false);
  const { made } = await FreezeSwitch.create(desk.chain, company, token, 30 * DAY);
  await made.adopt(company, token);
  await made.freeze(company, holder.address, now() + seconds, 'Checking a report.');
  const { value: id } = await desk.open(holder, token, 'Only one order is in dispute.');

  /** After the first case closes: freeze again, open another, and settle it with 50 held. */
  async function heldCase() {
    await made.freeze(company, holder.address, now() + DAY, 'A second report.');
    const statement = 'Only one refund is in dispute.';
    const { value: second } = await desk.open(holder, token, statement);
    const terms = { amount: 500_000_000n, until: now() + 3_600, latest: now() + 3 * DAY, claimant: who.claimant.publicKey(), decider: who.decider.publicKey() };
    await acceptOffer(desk, company, await signOffer(desk, holder, second, statement, terms));
    return second;
  }
  return { who, id, heldCase };
}
