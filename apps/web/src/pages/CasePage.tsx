import { useCallback, useEffect, useState } from 'react';
import { Desk, TESTNET, companyOf, formatAmount, historyOf, type CaseEvent, type Receipt, type Signer } from '@thawdesk/client';
import { IceBlock } from '../ice/IceBlock.tsx';
import { AccountLink, Failed, Problem, TxLink, When, useNow } from '../ui/parts.tsx';
import { useTitle } from '../ui/router.tsx';
import { messageOf, useTask } from '../ui/useTask.ts';
import { CaseActions } from './CaseActions.tsx';
import { EVENTS, answered, blockOf, headline, type FullCase } from './words.ts';

const desk = new Desk(TESTNET);

async function load(id: string): Promise<FullCase> {
  const record = await desk.case(id);
  const [deal, code, company, unanswered, frozenNow] = await Promise.all([
    desk.deal(id), desk.tokenCode(record.token), companyOf(desk, record.token), desk.unanswered(id), desk.isFrozen(record.token, record.holder),
  ]);
  const last = await company.freezeSwitch?.freezeOf(record.holder);
  return { record, deal, code, company, timed: last?.active ? last : null, unanswered, frozenNow };
}

export function CasePage({ id }: { id: string }) {
  useTitle('Case');
  const [full, setFull] = useState<FullCase | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  /** Null while it is being read. */
  const [history, setHistory] = useState<readonly CaseEvent[] | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  const now = useNow(full?.record.status === 'Held' || Boolean(full?.timed));

  const refresh = useCallback(async () => {
    try {
      const next = await load(id);
      setFull(next);
      // The page is complete without this list, so failing to read it only leaves it out.
      historyOf(desk, next.record).then(setHistory, () => setHistory([]));
    } catch (e) {
      setFailed(messageOf(e));
    }
  }, [id]);
  useEffect(() => { refresh(); }, [refresh]);

  if (failed) return <Failed title="This case cannot be shown">{failed}</Failed>;
  if (!full) return <main aria-busy="true"><h1>Reading the case</h1></main>;

  const { record, deal, company } = full;
  const act = (label: string, action: () => Promise<Receipt>) => run(label, async () => {
    const { hash } = await action();
    await refresh();
    setReceipt(hash);
  });
  const connect = (use: (signer: Signer) => void, signer: () => Promise<Signer>) => run('connect', async () => use(await signer()));

  return (
    <main>
      <IceBlock state={blockOf(full)} description={headline(full)} />
      <h1 aria-live="polite">{headline(full)}</h1>
      <dl>
        <div><dt>Balance when the case opened</dt><dd>{formatAmount(record.frozenBalance)} {full.code}</dd></div>
        <div><dt>Account holder</dt><dd><AccountLink address={record.holder} />, {full.frozenNow ? 'frozen now' : 'not frozen now'}</dd></div>
        <div><dt>Token company</dt><dd><AccountLink address={company.address} />{company.freezeSwitch && ', using freezes that must end'}</dd></div>
        {full.timed && <div><dt>This freeze ends</dt><dd><When at={full.timed.until} />, and then anyone can lift it</dd></div>}
        <div><dt>Opened</dt><dd><When at={record.openedAt} /></dd></div>
        <div><dt>Company answered</dt><dd>{answered(full) ?? <><When at={record.answeredAt!} />{full.unanswered && ', after more than 7 days of silence'}</>}</dd></div>
        {deal && (
          <>
            <div><dt>In dispute</dt><dd>{formatAmount(deal.terms.amount)} {full.code}</dd></div>
            <div><dt>Held in</dt><dd><AccountLink address={deal.vault} />, a contract used only for this case</dd></div>
            <div><dt>{record.status === 'Closed' ? 'It could be held until' : 'Anyone can send it back after'}</dt><dd><When at={deal.terms.until} />{record.status === 'Held' && <>. The decider can move that to <When at={deal.terms.latest} /> at the latest</>}</dd></div>
            <div><dt>Decider</dt><dd><AccountLink address={deal.terms.decider} /></dd></div>
            <div><dt>Claimed by</dt><dd><AccountLink address={deal.terms.claimant} /></dd></div>
            {deal.appealedAt && <div><dt>Appeal waiting since</dt><dd><When at={deal.appealedAt} /></dd></div>}
            {deal.refrozenAt && <div><dt>Frozen again after the deal</dt><dd><When at={deal.refrozenAt} /></dd></div>}
          </>
        )}
        {deal && record.settledAt && <div><dt>Deal signed by both sides</dt><dd><When at={record.settledAt} /></dd></div>}
        {deal && record.outcome === 'Ruled' && <div><dt>The decider's split</dt><dd>{formatAmount(deal.awarded)} {full.code} to the claimant, {formatAmount(deal.terms.amount - deal.awarded)} back to the holder</dd></div>}
        {record.closedAt && <div><dt>Closed</dt><dd><When at={record.closedAt} /></dd></div>}
      </dl>
      <section className="proof">
        <h2>Check it yourself</h2>
        {history === null && <p>Reading the transactions</p>}
        {history && history.length > 0 && <ol className="log">{history.map(({ name, tx, at }) => <li key={name + tx}><TxLink hash={tx}>{EVENTS[name]}</TxLink> <When at={at} /></li>)}</ol>}
        <p>Stellar's servers list these for about a week. After that, <AccountLink address={deal?.vault ?? desk.contract}>{deal ? 'the page of the contract that held the money' : 'the desk contract\'s page'}</AccountLink> still has them.</p>
        <p>The holder's statement has this fingerprint (SHA-256), so nobody can swap it for another later: <code>{record.statement}</code></p>
      </section>
      {receipt && <p role="status">Done. <TxLink hash={receipt}>See the transaction</TxLink>.</p>}
      {record.status !== 'Closed' && <CaseActions desk={desk} full={full} now={now} busy={busy !== null} act={act} connect={connect} />}
      <Problem>{error}</Problem>
    </main>
  );
}
