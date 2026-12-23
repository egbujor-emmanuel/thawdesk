import { useEffect, useState } from 'react';
import {
  Desk, DeskError, TESTNET, acceptOffer, companyOf, decodeOffer, formatAmount, prepareAcceptance, share, statementMatches, type Case, type Offer, type Signer,
} from '@thawdesk/client';
import { IceBlock } from '../ice/IceBlock.tsx';
import { AccountLink, CopyButton, Failed, Problem, TxLink, When } from '../ui/parts.tsx';
import { Link, useTitle } from '../ui/router.tsx';
import { messageOf, useTask } from '../ui/useTask.ts';
import { SignIn } from '../ui/SignIn.tsx';
import { peopleAt } from '../ui/practice.ts';

interface Loaded {
  readonly offer: Offer;
  readonly record: Case;
  readonly company: string;
  readonly code: string;
  /** What the account holds now, not when the case was opened. */
  readonly balance: bigint;
  /** Why the network would refuse this today, or null if it would go through. */
  readonly refusal: string | null;
  readonly severalSigners: boolean;
}

const desk = new Desk(TESTNET);

async function load(encoded: string): Promise<Loaded> {
  if (!encoded) throw new DeskError('This page opens from an offer link. Ask the account holder to send theirs.');
  const offer = decodeOffer(encoded);
  const record = await desk.case(offer.caseId);
  if (!statementMatches(offer, record.statement)) throw new DeskError('The statement in this link is not the one put on record. Do not sign it.');
  const [{ address: company }, code, balance] = await Promise.all([
    companyOf(desk, record.token), desk.tokenCode(record.token), desk.balanceOf(record.token, record.holder),
  ]);
  const [refusal, severalSigners] = record.status === 'Open'
    ? await Promise.all([prepareAcceptance(desk, company, offer).then(() => null, messageOf), desk.chain.needsMoreSignatures(company)])
    : [null, false];
  return { offer, record, company, code, balance, refusal, severalSigners };
}

export function OfferPage() {
  useTitle('Read an offer');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const { busy, error, run } = useTask();

  useEffect(() => {
    load(location.hash.slice(1)).then(setLoaded, (e: unknown) => setFailed(messageOf(e)));
  }, []);

  if (failed) return <Failed title="This offer cannot be used">{failed}</Failed>;
  if (!loaded) return <main aria-busy="true"><h1>Checking the offer with the network</h1></main>;

  const { offer, record, company, code, balance, refusal, severalSigners } = loaded;
  const { terms } = offer;
  const held = `${formatAmount(terms.amount)} ${code}`;
  const waiting = record.status === 'Open' && !tx;
  const total = record.status === 'Open' ? balance : record.frozenBalance;
  const freed = `${formatAmount(total - terms.amount)} ${code}`;
  const accept = (signer: () => Promise<Signer>) => run('accept', async () => {
    const wallet = await signer();
    if (wallet.address !== company) throw new DeskError(`Only the token company can accept this. Use the account ${company}.`);
    setTx((await acceptOffer(desk, wallet, offer)).hash);
  });

  return (
    <main>
      <IceBlock
        state={{ amount: tx ? freed : `${formatAmount(total)} ${code}`, disputedShare: share(terms.amount, total), ice: tx ? 'disputed' : waiting ? 'all' : 'none' }}
        description={`${held} of ${formatAmount(total)} ${code} is in dispute`}
      />
      <h1>{tx ? `Done. ${held} is held and ${freed} is free.` : `Hold ${held}, and free the other ${freed}`}</h1>
      <blockquote>{offer.statement}</blockquote>
      <dl>
        <div><dt>Frozen account</dt><dd><AccountLink address={record.holder} /></dd></div>
        <div><dt>Claimed by</dt><dd><AccountLink address={terms.claimant} /></dd></div>
        <div><dt>Decider</dt><dd><AccountLink address={terms.decider} /></dd></div>
        <div><dt>Held until</dt><dd><When at={terms.until} /></dd></div>
        <div><dt>Never held past</dt><dd><When at={terms.latest} /></dd></div>
      </dl>
      {tx && <p><TxLink hash={tx}>See the transaction</TxLink>, or <Link to={`/case/${offer.caseId}`}>follow the case</Link>.</p>}
      {!tx && !waiting && <p>This case has already moved on. <Link to={`/case/${offer.caseId}`}>See where it stands</Link>.</p>}
      {waiting && refusal && <><Problem>{`The network would refuse this offer now. ${refusal}`}</Problem><p>If it has run out, ask the holder to sign a new one. An offer from <Link to="/try">Try it</Link> lasts two minutes.</p></>}
      {waiting && !refusal && (
        <>
          <p>We ran this deal against the network without sending it, and it would go through: the holder's signature is real and covers exactly these terms. Yours unfreezes the account and moves the disputed part to a contract used only for this case, in one transaction. You can still freeze that account again later, and the case would show it.</p>
          {!severalSigners && <SignIn people={peopleAt(desk.chain, [company])} busy={busy !== null} verb="Accept as your" walletLabel={busy === 'accept' ? 'Waiting for the signature' : 'Accept with Varial'} onSign={accept} />}
          <SeveralSigners open={severalSigners} company={company} offer={offer} busy={busy} run={run} onDone={setTx} />
        </>
      )}
      <Problem>{error}</Problem>
    </main>
  );
}

interface SignersProps {
  open: boolean;
  company: string;
  offer: Offer;
  busy: string | null;
  run: (label: string, action: () => Promise<void>) => void;
  onDone: (tx: string) => void;
}

/** Real token companies rarely let one person sign. This passes the deal around as text. */
function SeveralSigners({ open, company, offer, busy, run, onDone }: SignersProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [signed, setSigned] = useState('');
  return (
    <details open={open}>
      <summary>{open ? 'This company needs more than one signature' : 'Does your company need more than one signature?'}</summary>
      <div className="stack">
        {!draft && <button className="plain" disabled={busy !== null} onClick={() => run('prepare', async () => setDraft(await prepareAcceptance(desk, company, offer)))}>{busy === 'prepare' ? 'Preparing' : 'Prepare it for signing'}</button>}
        {draft && (
          <>
            <p>Everyone signs this text in the tool you already use, such as <a href="https://lab.stellar.org/transaction/sign" target="_blank" rel="noreferrer">Stellar Lab</a>. It stays valid for a day, as long as the company account sends nothing else first.</p>
            <p className="link-text">{draft}</p>
            <CopyButton text={draft}>Copy the transaction</CopyButton>
            <label>Paste it back once it is signed<textarea rows={3} value={signed} onChange={(e) => setSigned(e.target.value)} spellCheck={false} /></label>
            <button disabled={busy !== null || !signed.trim()} onClick={() => run('submit', async () => onDone((await desk.chain.submit(signed)).hash))}>{busy === 'submit' ? 'Sending' : 'Send the signed deal'}</button>
          </>
        )}
      </div>
    </details>
  );
}
