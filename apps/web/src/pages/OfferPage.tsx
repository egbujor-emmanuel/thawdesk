import { useEffect, useState } from 'react';
import { Desk, DeskError, TESTNET, acceptOffer, companyOf, decodeOffer, formatAmount, share, statementMatches, type Case, type Offer } from '@thawdesk/client';
import { IceBlock } from '../ice/IceBlock.tsx';
import { AccountLink, Problem, TxLink, When } from '../ui/parts.tsx';
import { Link, useTitle } from '../ui/router.tsx';
import { messageOf, useTask } from '../ui/useTask.ts';
import { connectWallet } from '../ui/wallet.ts';

interface Loaded { readonly offer: Offer; readonly record: Case; readonly company: string; readonly code: string; readonly expired: boolean }

const desk = new Desk(TESTNET);

async function load(encoded: string): Promise<Loaded> {
  if (!encoded) throw new DeskError('This page opens from an offer link. Ask the account holder to send theirs.');
  const offer = decodeOffer(encoded);
  const record = await desk.case(offer.caseId);
  if (!statementMatches(offer, record.statement)) throw new DeskError('The statement in this link is not the one put on record. Do not sign it.');
  const [{ address: company }, code, ledger] = await Promise.all([companyOf(desk, record.token), desk.tokenCode(record.token), desk.chain.ledger()]);
  const expired = ledger > offer.expiresAtLedger || offer.terms.until <= Date.now() / 1000;
  return { offer, record, company, code, expired };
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

  if (failed) return <main><h1>This offer cannot be used</h1><Problem>{failed}</Problem></main>;
  if (!loaded) return <main aria-busy="true"><h1>Reading the offer</h1></main>;

  const { offer, record, company, code, expired } = loaded;
  const { terms } = offer;
  const held = `${formatAmount(terms.amount)} ${code}`;
  const freed = `${formatAmount(record.frozenBalance - terms.amount)} ${code}`;
  const waiting = record.status === 'Open' && !tx;
  const accept = () => run('accept', async () => {
    const wallet = await connectWallet();
    if (wallet.address !== company) throw new DeskError(`Only the token company can accept this. Connect the account ${company}.`);
    setTx((await acceptOffer(desk, wallet, offer)).hash);
  });

  return (
    <main>
      <IceBlock
        state={{ amount: tx ? freed : `${formatAmount(record.frozenBalance)} ${code}`, disputedShare: share(terms.amount, record.frozenBalance), ice: tx ? 'disputed' : waiting ? 'all' : 'none' }}
        description={`${held} of ${formatAmount(record.frozenBalance)} ${code} is in dispute`}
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
      {waiting && expired && <Problem>This offer has run out. Ask the holder to sign a new one.</Problem>}
      {waiting && !expired && (
        <>
          <p>The holder has already signed exactly these terms. Your signature unfreezes the account and moves the disputed part to a contract used only for this case, in one transaction. You can still freeze that account again later, and the case would show it.</p>
          <button disabled={busy !== null} onClick={accept}>{busy ? 'Waiting for your wallet' : 'Accept with Freighter'}</button>
        </>
      )}
      <Problem>{error}</Problem>
    </main>
  );
}
