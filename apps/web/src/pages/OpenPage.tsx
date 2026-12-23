import { useState, type FormEvent } from 'react';
import { Asset } from '@stellar/stellar-sdk';
import {
  ANSWER_WINDOW_DAYS, DAY, Desk, DeskError, LONGEST_HOLD_DAYS, TESTNET, encodeOffer, fingerprint, formatAmount, canReceive, lookUp, parseAmount, readPayee, share, signOffer, toHex,
  type Holding, type Offer, type Signer,
} from '@thawdesk/client';
import { IceBlock } from '../ice/IceBlock.tsx';
import { CopyButton, Problem, When } from '../ui/parts.tsx';
import { Link, useTitle } from '../ui/router.tsx';
import { useTask } from '../ui/useTask.ts';
import { SignIn } from '../ui/SignIn.tsx';
import { latestPeople } from '../ui/practice.ts';

interface Frozen { readonly wallet: Signer; readonly holdings: readonly Holding[] }

const desk = new Desk(TESTNET);

function wholeDays(form: FormData, name: string): number {
  const days = Number(form.get(name));
  if (!Number.isInteger(days) || days < 1 || days > LONGEST_HOLD_DAYS) throw new DeskError(`Use between 1 and ${LONGEST_HOLD_DAYS} days.`);
  return days;
}

/** Opens a case, or picks up one opened earlier with the same statement. */
async function caseFor(wallet: Signer, token: string, statement: string): Promise<string> {
  const active = await desk.activeCase(token, wallet.address);
  if (!active) return (await desk.open(wallet, token, statement)).value;
  const { statement: recorded } = await desk.case(active);
  if (recorded !== toHex(fingerprint(statement))) {
    throw new DeskError('You already have an open case for this balance, with a different statement. Type that statement exactly, or withdraw the case first.');
  }
  return active;
}

export function OpenPage() {
  useTitle('Open a case');
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [picked, setPicked] = useState(0);
  const [offer, setOffer] = useState<Offer | null>(null);
  const { busy, error, run } = useTask();
  const holding = frozen?.holdings[picked];

  const connect = (signer: () => Promise<Signer>) => run('connect', async () => {
    const wallet = await signer();
    const { holdings } = await lookUp(TESTNET, wallet.address);
    const stuck = holdings.filter((h) => h.state === 'frozen' && h.balance > 0n);
    const wanted = new URLSearchParams(location.search);
    setPicked(Math.max(0, stuck.findIndex((h) => h.code === wanted.get('code') && h.issuer === wanted.get('company'))));
    setFrozen({ wallet, holdings: stuck });
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    run('sign', async () => {
      const amount = parseAmount(String(form.get('amount')));
      if (amount <= 0n || amount > holding!.balance) throw new DeskError(`Enter an amount between 0 and ${formatAmount(holding!.balance)}.`);
      const [days, most] = [wholeDays(form, 'days'), wholeDays(form, 'most')];
      if (most < days) throw new DeskError('The longest possible hold cannot be shorter than the hold itself.');
      const statement = String(form.get('statement')).trim();
      const claimant = readPayee(String(form.get('claimant')));
      const decider = readPayee(String(form.get('decider')));
      if (!(await canReceive(TESTNET, claimant, holding!.code, holding!.issuer))) {
        throw new DeskError(`The person claiming it cannot receive ${holding!.code} yet, so a ruling could not pay them. Ask them to add ${holding!.code} to their wallet first.`);
      }
      const token = new Asset(holding!.code, holding!.issuer).contractId(TESTNET.passphrase);
      const id = await caseFor(frozen!.wallet, token, statement);
      const now = Math.floor(Date.now() / 1000);
      // An hour's margin keeps the longest hold inside the contract's own limit.
      const latest = now + most * DAY - DAY / 24;
      const terms = { amount, until: Math.min(now + days * DAY, latest), latest, claimant, decider };
      setOffer(await signOffer(desk, frozen!.wallet, id, statement, terms));
    });
  };

  if (offer && holding) return <Signed offer={offer} holding={holding} />;
  if (!frozen) {
    return (
      <main>
        <h1>Open a case for a frozen balance</h1>
        <p>You will say which amount is in dispute and sign an offer to have only that part held. You sign twice: once to put the case on record, once for the offer.</p>
        <SignIn people={latestPeople(desk.chain).filter(({ part }) => part === 'holder' || part === 'supplier')} busy={busy !== null} verb="Act as your" walletLabel={busy ? 'Connecting' : 'Connect Varial'} onSign={connect} />
        <Problem>{error}</Problem>
        <p>No frozen balance? <Link to="/try">Try the whole thing with test money</Link>. That needs no wallet.</p>
      </main>
    );
  }
  if (!holding) return <main><h1>Nothing in this account is frozen</h1><p>A case can only be opened for a frozen balance on the test network. <Link to="/try">Try it with test money</Link>.</p></main>;

  return (
    <main>
      <IceBlock state={{ amount: `${formatAmount(holding.balance)} ${holding.code}`, disputedShare: 0, ice: 'all' }} description={`${formatAmount(holding.balance)} ${holding.code}, all frozen`} />
      <h1>What is really in dispute?</h1>
      <form onSubmit={submit} className="stack">
        {frozen.holdings.length > 1 && (
          <label>Frozen balance<select value={picked} onChange={(e) => setPicked(Number(e.target.value))}>{frozen.holdings.map((h, i) => <option key={h.code + h.issuer} value={i}>{formatAmount(h.balance)} {h.code}</option>)}</select></label>
        )}
        <label>Amount in dispute<input name="amount" inputMode="decimal" required /></label>
        <label>What happened<textarea name="statement" rows={3} maxLength={500} required /><small>The company reads this in your link. Only its fingerprint goes on the public record.</small></label>
        <label>Address of the person claiming it<input name="claimant" spellCheck={false} required /></label>
        <label>Address of a neutral decider<input name="decider" spellCheck={false} required /><small>Someone both of you accept. They can split only the held amount, never more.</small></label>
        <div className="pair">
          <label>Hold for, in days<input name="days" type="number" min={1} max={LONGEST_HOLD_DAYS} defaultValue={30} required /></label>
          <label>Never longer than, in days<input name="most" type="number" min={1} max={LONGEST_HOLD_DAYS} defaultValue={60} required /></label>
        </div>
        <button disabled={busy !== null}>{busy ? 'Waiting for the signatures' : 'Sign the offer'}</button>
        <Problem>{error}</Problem>
      </form>
    </main>
  );
}

function Signed({ offer, holding }: { offer: Offer; holding: Holding }) {
  const link = `${location.origin}/offer#${encodeOffer(offer)}`;
  const signBy = Math.min(offer.terms.until, Math.floor(Date.now() / 1000) + ANSWER_WINDOW_DAYS * DAY);
  return (
    <main>
      <IceBlock state={{ amount: `${formatAmount(holding.balance)} ${holding.code}`, disputedShare: share(offer.terms.amount, holding.balance), ice: 'all' }} description="Still frozen, waiting for the company to sign" />
      <h1>Send this link to the company that froze you</h1>
      <p>If they sign it before <When at={signBy} />, {formatAmount(holding.balance - offer.terms.amount)} {holding.code} is freed at once. The link cannot be changed or used by anyone else.</p>
      <p className="link-text">{link}</p>
      <CopyButton text={link}>Copy the link</CopyButton>
      <p><Link to={`/case/${offer.caseId}`}>See the public record of your case</Link></p>
    </main>
  );
}
