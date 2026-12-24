import { useState, type FormEvent } from 'react';
import { DeskError, encodeOffer, formatAmount, parseAmount, share, type Offer } from '@thawdesk/client';
import { IceBlock } from '../ice/IceBlock.tsx';
import type { BlockState } from '../ice/scene.ts';
import { DealForm } from '../ui/DealForm.tsx';
import { CopyButton, Problem, TxLink, useNow } from '../ui/parts.tsx';
import { Link, useTitle } from '../ui/router.tsx';
import { messageOf } from '../ui/useTask.ts';
import { Ruling } from './CaseActions.tsx';
import { BALANCE, BILL, useRehearsal, type Stage } from './useRehearsal.ts';

/** A share this small is only a line on the block, so say where to look. */
const THIN = 0.004;
const CODE = 'test dollars';

function heading(stage: Stage, offer: Offer | null, balance: bigint): string {
  switch (stage) {
    case 'setup': return 'Creating a test company and a test shop. This takes about half a minute.';
    case 'free': return 'The shop has 80,000 in test dollars, and it can spend all of it.';
    case 'frozen': return 'The company froze the shop. All 80,000 is stuck.';
    case 'refused': return 'The network refused the payment. Now offer the company a deal.';
    case 'offered': return 'The shop has signed its offer. Now you are the company.';
    case 'held': return offer!.terms.amount === BALANCE
      ? 'Everything is in dispute, so all of it is held. It now has an end date.'
      : `${formatAmount(offer!.terms.amount)} is held. The shop can spend the other ${formatAmount(balance)}.`;
    case 'returned': return 'The held money went back to the shop.';
    case 'ruled': return 'The decider split the held money. The dispute is over.';
  }
}

function scaleNote(amount: bigint): string {
  const part = `${formatAmount(amount)} of ${formatAmount(BALANCE)}`;
  return share(amount, BALANCE) < THIN ? `${part} is only the thin red line on the right edge.` : `the red part is ${part}.`;
}

type Practice = ReturnType<typeof useRehearsal>;

export function Rehearse() {
  useTitle('Try it with test money');
  const practice = useRehearsal();
  const { stage, people, balance, offer, lines, error, actions } = practice;
  const over = stage === 'returned' || stage === 'ruled';
  const words = heading(stage, offer, balance);
  const block: BlockState = {
    amount: stage === 'setup' ? '' : `${formatAmount(balance)} TESTUSD`,
    disputedShare: offer ? share(offer.terms.amount, BALANCE) : 0,
    ice: stage === 'frozen' || stage === 'refused' || stage === 'offered' ? 'all' : stage === 'held' ? 'disputed' : 'none',
  };

  return (
    <main>
      <IceBlock state={block} description={words} />
      <div className="split">
        <div className="words">
          <h1 aria-live="polite">{words}</h1>
          {offer && !over && <p className="note">Drawn to scale: {scaleNote(offer.terms.amount)}</p>}
          <div className="step">{people ? <Controls {...practice} /> : error && <button onClick={actions.setUp}>Try again</button>}</div>
          <Problem>{error}</Problem>
        </div>
        {lines.length > 0 && (
          <section>
            <h2>What just happened on the network</h2>
            <ol className="log">
              {lines.map((l, i) => <li key={i} className={l.refused ? 'refused' : undefined}>{l.tx ? <TxLink hash={l.tx}>{l.text}</TxLink> : l.text}</li>)}
            </ol>
            {offer && <p><Link to={`/case/${offer.caseId}`}>See this case as the public sees it</Link></p>}
            {stage !== 'free' && !over && <button className="text" onClick={actions.restart}>Start again with a new shop</button>}
          </section>
        )}
      </div>
    </main>
  );
}

function Controls({ stage, busy, offer, balance, releasedAt, lines, actions }: Practice) {
  const working = busy !== null;
  switch (stage) {
    case 'free': return <button disabled={working} onClick={actions.freeze}>{working ? 'Freezing' : 'Freeze the shop'}</button>;
    case 'frozen': return <button disabled={working} onClick={actions.payWhileFrozen}>{working ? 'Paying' : 'Pay a supplier 1,000'}</button>;
    case 'refused': return <DealForm balance={BALANCE} busy={working} label={working ? 'Opening a case and signing' : 'Sign the offer as the shop'} onSubmit={actions.offer} />;
    case 'offered': return <AsCompany offer={offer!} busy={busy} accept={actions.accept} cheat={actions.cheat} />;
    case 'held': return <WhileHeld {...{ offer: offer!, busy, balance, releasedAt, actions }} paid={lines.some((l) => l.text === 'Shop paid a supplier 1,000')} />;
    case 'returned':
    case 'ruled': return <><button onClick={actions.restart}>Start again</button><Link to={`/case/${offer!.caseId}`} className="button plain">Read the public record</Link></>;
    default: return null;
  }
}

function AsCompany({ offer, busy, accept, cheat }: { offer: Offer; busy: string | null; accept: () => void; cheat: (amount: bigint) => void }) {
  const signed = offer.terms.amount;
  const most = signed * 2n > BALANCE ? BALANCE : signed * 2n;
  const [amount, setAmount] = useState(() => formatAmount(most));
  const [error, setError] = useState<string | null>(null);
  const link = `${location.origin}/offer#${encodeOffer(offer)}`;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    try {
      const units = parseAmount(amount);
      if (units === signed) throw new DeskError('That is what the shop signed. Type any other amount.');
      if (units <= 0n || units > BALANCE) throw new DeskError(`Enter an amount between 0 and ${formatAmount(BALANCE)}.`);
      setError(null);
      cheat(units);
    } catch (caught) {
      setError(messageOf(caught));
    }
  };
  return (
    <div className="stack">
      <div className="step">
        <button disabled={busy !== null} onClick={accept}>{busy === 'accept' ? 'Signing' : 'Accept as the company'}</button>
        <a className="button plain" href={link} target="_blank" rel="noreferrer">Open the offer link</a>
        <CopyButton text={link}>Copy the link</CopyButton>
      </div>
      <p className="note">The link is what a real shop would send its token company. It opens in this browser as your test company, and this page notices when you accept there.</p>
      {signed < BALANCE && (
        <form className="stack" onSubmit={submit}>
          <h2>Or try to cheat</h2>
          <label>Change what the shop signed to<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
          <button className="plain" disabled={busy !== null}>{busy === 'cheat' ? 'Sending it to the network' : 'Send the changed deal'}</button>
          <Problem>{error}</Problem>
        </form>
      )}
    </div>
  );
}

type HeldProps = Pick<Practice, 'busy' | 'balance' | 'releasedAt' | 'actions'> & { offer: Offer; paid: boolean };

function WhileHeld({ offer, busy, balance, releasedAt, actions, paid }: HeldProps) {
  const wait = Math.max(0, releasedAt - useNow(true));
  const working = busy !== null;
  return (
    <div className="stack">
      {!paid && balance >= BILL && <button disabled={working} onClick={actions.payBill}>{busy === 'pay' ? 'Paying' : 'Pay the supplier 1,000'}</button>}
      <h2>How should the dispute end?</h2>
      {wait > 0 && (
        <details>
          <summary>You are the decider, and you split it</summary>
          <Ruling held={offer.terms.amount} code={CODE} busy={working} onRule={actions.rule} />
        </details>
      )}
      <p>{wait > 0 ? `Nobody decides. In ${wait} seconds the time limit passes, and anyone can send the money back.` : 'The time limit has passed, so the decider can no longer split this money, and nobody can keep it. To be the decider, start again and split it within two minutes.'}</p>
      <button className={!paid ? 'plain' : undefined} disabled={working || wait > 0} onClick={actions.release}>{busy === 'release' ? 'Sending back' : 'Send the held money back'}</button>
    </div>
  );
}
