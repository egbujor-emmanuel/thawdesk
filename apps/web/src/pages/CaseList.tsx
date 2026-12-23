import { useEffect, useState, type FormEvent } from 'react';
import {
  ANSWER_WINDOW_DAYS, DAY, Desk, TESTNET, casesFor, formatAmount, readAddress, type ListedCase, type Role,
} from '@thawdesk/client';
import { Problem, When, useNow } from '../ui/parts.tsx';
import { Link, useTitle } from '../ui/router.tsx';
import { useTask } from '../ui/useTask.ts';
import { latestPeople } from '../ui/practice.ts';
import { connectWallet } from '../ui/wallet.ts';

const PAGE = 20;
const desk = new Desk(TESTNET);

interface Found { readonly address: string; readonly cases: readonly ListedCase[]; readonly more: boolean; readonly skip: number }

const PART: Record<Role, string> = { company: 'Your token', holder: 'Your money', claimant: 'Your claim', decider: 'You decide' };

/** What this case is waiting for, as it looks to this reader. `yours` puts it first. */
function nextStep({ record, deal, roles, unanswered }: ListedCase, now: number): { yours: boolean; text: string; by?: number } {
  const mine = (role: Role) => roles.includes(role);
  if (record.status === 'Closed') return { yours: false, text: 'Closed' };
  if (record.status === 'Open') {
    const by = record.openedAt + ANSWER_WINDOW_DAYS * DAY;
    if (record.answeredAt) return { yours: false, text: 'The company answered. No deal yet' };
    if (unanswered) return { yours: mine('company'), text: 'No answer in 7 days, and that is on record' };
    return { yours: mine('company'), text: mine('company') ? 'Waiting for your answer until' : 'Waiting for the company until', by };
  }
  if (now >= deal!.terms.until) return { yours: mine('holder'), text: 'Time is up. Anyone can send the money back' };
  if (deal!.appealedAt) {
    const by = deal!.appealedAt + ANSWER_WINDOW_DAYS * DAY;
    if (now > by) return { yours: mine('holder'), text: 'The appeal was ignored. Anyone can send the money back' };
    return { yours: mine('decider'), text: mine('decider') ? 'The holder appealed. Reply by' : 'Appeal waiting for the decider until', by };
  }
  return { yours: mine('decider'), text: mine('decider') ? 'Rule on it before' : 'Held until', by: deal!.terms.until };
}

export function CaseList() {
  useTitle('Find a case');
  const [text, setText] = useState(() => new URLSearchParams(location.search).get('for') ?? '');
  const [found, setFound] = useState<Found | null>(null);
  const { busy, error, run } = useTask();

  const search = (typed: string, skip = 0) => run('look', async () => {
    setFound(null);
    const address = readAddress(typed);
    const { cases, more } = await casesFor(desk, address, skip);
    history.replaceState(null, '', `/cases?for=${address}`);
    setFound({ address, cases, more, skip });
  });
  const submit = (e: FormEvent) => { e.preventDefault(); search(text); };
  const fillMine = () => run('connect', async () => {
    const { address } = await connectWallet();
    setText(address);
    await search(address);
  });
  const practice = latestPeople(desk.chain).filter(({ part }) => part !== 'supplier');
  // Opening a saved link shows its list straight away. Once only.
  useEffect(() => { if (text) search(text); }, []);

  return (
    <main className="reading">
      <h1>Find every case you are part of</h1>
      <p>Token companies see every case about their tokens. Holders, claimants and deciders see the ones that name them. The list comes from the contract itself, so nobody has to send you a link.</p>
      <form onSubmit={submit} className="lookup">
        <label htmlFor="who">Your public address</label>
        <div className="field">
          <input id="who" value={text} onChange={(e) => setText(e.target.value)} placeholder="Stellar address, starting with G" autoComplete="off" spellCheck={false} required />
          <button disabled={busy !== null}>{busy ? 'Looking' : 'Find cases'}</button>
        </div>
        <div className="under"><span>Nothing to sign.</span><button type="button" className="text" disabled={busy !== null} onClick={fillMine}>Use my Varial address</button></div>
        {practice.length > 0 && (
          <div className="under practice"><span>See what each side sees:</span>{practice.map(({ name, signer: { address } }) => <button key={address} type="button" className="text" disabled={busy !== null} onClick={() => { setText(address); search(address); }}>your {name}</button>)}</div>
        )}
        <Problem>{error}</Problem>
      </form>
      {found && <Results found={found} busy={busy !== null} onPage={(skip) => search(found.address, skip)} />}
    </main>
  );
}

function Results({ found, busy, onPage }: { found: Found; busy: boolean; onPage: (skip: number) => void }) {
  const now = useNow(true);
  const rows = found.cases.map((c) => ({ ...c, next: nextStep(c, now) }));
  const yours = rows.filter(({ next }) => next.yours).length;
  if (rows.length === 0) return <p role="status">No case on the test network names this address. <Link to="/try">Make one with test money</Link>, or <Link to="/open">open one</Link> for a frozen balance.</p>;
  return (
    <section aria-live="polite">
      <h2>{yours === 0 ? 'Nothing is waiting for you' : yours === 1 ? 'One case is waiting for you' : `${yours} cases are waiting for you`}</h2>
      <ul className="rows cases">
        {rows.sort((a, b) => Number(b.next.yours) - Number(a.next.yours)).map(({ record, deal, code, roles, next }) => (
          <li key={record.id}>
            <Link to={`/case/${record.id}`} className={next.yours ? 'row yours' : 'row'}>
              <strong>{formatAmount(deal?.terms.amount ?? record.frozenBalance)} {code}</strong>
              <span>{next.text}{next.by && <> <When at={next.by} /></>}<small>{roles.map((r) => PART[r]).join(', ')}. {deal ? 'In dispute' : 'Frozen'}. Opened <When at={record.openedAt} /></small></span>
            </Link>
          </li>
        ))}
      </ul>
      {(found.more || found.skip > 0) && (
        <div className="step">
          {found.skip > 0 && <button className="plain" disabled={busy} onClick={() => onPage(found.skip - PAGE)}>Newer cases</button>}
          {found.more && <button className="plain" disabled={busy} onClick={() => onPage(found.skip + PAGE)}>Older cases</button>}
        </div>
      )}
    </section>
  );
}
