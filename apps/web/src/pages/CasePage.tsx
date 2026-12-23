import { useCallback, useEffect, useState } from 'react';
import { Desk, TESTNET, companyOf, formatAmount, share, type Case, type Company, type Deal, type Outcome, type Receipt, type Signer, type TimedFreeze } from '@thawdesk/client';
import { IceBlock } from '../ice/IceBlock.tsx';
import type { BlockState } from '../ice/scene.ts';
import { AccountLink, Failed, Problem, TxLink, When, useNow } from '../ui/parts.tsx';
import { useTitle } from '../ui/router.tsx';
import { messageOf, useTask } from '../ui/useTask.ts';
import { CaseActions } from './CaseActions.tsx';

export interface FullCase {
  readonly record: Case;
  readonly deal: Deal | null;
  readonly code: string;
  readonly company: Company;
  /** Set if this freeze has an end date. */
  readonly timed: TimedFreeze | null;
  readonly unanswered: boolean;
  readonly frozenNow: boolean;
}

const desk = new Desk(TESTNET);

async function load(id: string): Promise<FullCase> {
  const record = await desk.case(id);
  const [deal, code, company, unanswered, frozenNow] = await Promise.all([
    desk.deal(id), desk.tokenCode(record.token), companyOf(desk, record.token), desk.unanswered(id), desk.isFrozen(record.token, record.holder),
  ]);
  const last = await company.freezeSwitch?.freezeOf(record.holder);
  return { record, deal, code, company, timed: last?.active ? last : null, unanswered, frozenNow };
}

const ENDINGS: Record<Exclude<Outcome, 'Pending' | 'Ruled'>, string> = {
  Withdrawn: 'The holder withdrew this case.',
  Lifted: 'The company unfroze the account without a deal.',
  Expired: 'The time ran out, so the held money went back to the holder.',
  Dropped: 'The company gave the held money back early.',
};

function headline({ record, deal, code, unanswered }: FullCase): string {
  if (record.outcome === 'Ruled' && record.status === 'Closed') return `The decider gave ${formatAmount(deal!.awarded)} ${code} to the claimant and sent the other ${formatAmount(deal!.terms.amount - deal!.awarded)} back.`;
  if (record.status === 'Held' && record.outcome === 'Ruled') return `The decider ruled. ${formatAmount(deal!.held)} ${code} still has to be sent back to the holder.`;
  if (record.status === 'Held') return `${formatAmount(deal!.held)} ${code} is held. ${deal!.terms.amount < record.frozenBalance ? 'The rest was freed.' : 'All of it was in dispute.'}`;
  if (record.status === 'Closed') return record.outcome === 'Pending' || record.outcome === 'Ruled' ? 'This case is closed.' : ENDINGS[record.outcome];
  if (unanswered) return 'The company did not answer within 7 days.';
  return record.answeredAt ? 'The company answered, but has not accepted a deal.' : 'Waiting for the company to answer.';
}

function blockOf({ record, deal, code, frozenNow }: FullCase): BlockState {
  const money = (n: bigint) => `${formatAmount(n)} ${code}`;
  const disputedShare = deal ? share(deal.terms.amount, record.frozenBalance) : 0;
  if (record.status === 'Open') return { amount: money(record.frozenBalance), disputedShare, ice: frozenNow ? 'all' : 'none' };
  if (record.status === 'Held') return { amount: money(record.frozenBalance - deal!.terms.amount), disputedShare, ice: 'disputed' };
  return { amount: money(record.frozenBalance - (deal?.awarded ?? 0n)), disputedShare, ice: 'none' };
}

export function CasePage({ id }: { id: string }) {
  useTitle('Case');
  const [full, setFull] = useState<FullCase | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  const now = useNow(full?.record.status === 'Held' || Boolean(full?.timed));

  const refresh = useCallback(() => load(id).then(setFull, (e: unknown) => setFailed(messageOf(e))), [id]);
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
        <div><dt>Balance when frozen</dt><dd>{formatAmount(record.frozenBalance)} {full.code}</dd></div>
        <div><dt>Account holder</dt><dd><AccountLink address={record.holder} />, {full.frozenNow ? 'frozen now' : 'not frozen now'}</dd></div>
        <div><dt>Token company</dt><dd><AccountLink address={company.address} />{company.freezeSwitch && ', using freezes that must end'}</dd></div>
        {full.timed && <div><dt>This freeze ends</dt><dd><When at={full.timed.until} />, and then anyone can lift it</dd></div>}
        <div><dt>Opened</dt><dd><When at={record.openedAt} /></dd></div>
        <div><dt>Company answered</dt><dd>{record.answeredAt ? <When at={record.answeredAt} /> : deal ? 'By accepting the offer' : record.outcome === 'Lifted' ? 'By unfreezing the account' : record.status === 'Open' ? 'Not yet' : 'Never'}{full.unanswered && record.status !== 'Open' && ', after more than 7 days of silence'}</dd></div>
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
      {receipt && <p role="status">Done. <TxLink hash={receipt}>See the transaction</TxLink>.</p>}
      {record.status !== 'Closed' && <CaseActions desk={desk} full={full} now={now} busy={busy !== null} act={act} connect={connect} />}
      <Problem>{error}</Problem>
    </main>
  );
}
