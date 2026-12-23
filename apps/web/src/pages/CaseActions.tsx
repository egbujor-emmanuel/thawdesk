import { useState, type FormEvent, type ReactNode } from 'react';
import { ANSWER_WINDOW_DAYS, DAY, formatAmount, parseAmount, type Desk, type Receipt, type Signer } from '@thawdesk/client';
import { anyone } from '../ui/visitor.ts';
import { SignIn } from '../ui/SignIn.tsx';
import { peopleAt } from '../ui/practice.ts';
import type { FullCase } from './CasePage.tsx';

interface Props {
  desk: Desk;
  full: FullCase;
  now: number;
  busy: boolean;
  act: (label: string, action: () => Promise<Receipt>) => void;
  connect: (use: (signer: Signer) => void, signer: () => Promise<Signer>) => void;
}

/** What this visitor can do now. The contract checks every one of these again. */
export function CaseActions({ desk, full, now, busy, act, connect }: Props) {
  const [me, setMe] = useState<Signer | null>(null);
  const { record, deal, company, timed, frozenNow } = full;
  const { freezeSwitch } = company;
  const { id } = record;
  const open = record.status === 'Open';
  const appealDue = deal?.appealedAt ? deal.appealedAt + ANSWER_WINDOW_DAYS * DAY : Infinity;
  // After a ruling, money is still held only if the holder could not be paid at the time.
  const ruled = record.outcome === 'Ruled';
  const over = deal !== null && now > Math.min(deal.terms.until, appealDue);
  const canRelease = deal !== null && (ruled || over);
  const undecided = deal !== null && !ruled;

  const forAnyone: ReactNode[] = [];
  const button = (label: string, action: () => Promise<Receipt>) => <button key={label} disabled={busy} onClick={() => act(label, action)}>{label}</button>;
  if (canRelease) forAnyone.push(button('Send the held money back', async () => desk.release(await anyone(desk), id)));
  if (freezeSwitch && timed && now >= timed.until) forAnyone.push(button('End the freeze, its date has passed', async () => freezeSwitch.expire(await anyone(desk), record.holder)));
  if (open && !frozenNow) forAnyone.push(button('Record that the freeze was lifted', async () => desk.noteLifted(await anyone(desk), id)));
  if (deal && frozenNow && !deal.refrozenAt) forAnyone.push(button('Record that the holder was frozen again', async () => desk.reportRefreeze(await anyone(desk), id)));

  const mine = peopleAt(desk.chain, [record.holder, company.address, ...(deal ? [deal.terms.decider] : [])]);
  const roles: ReactNode[] = [];
  if (me?.address === record.holder) {
    if (open) roles.push(button('Withdraw the case', () => desk.withdraw(me, id)));
    if (undecided && !over && !deal!.appealUsed) roles.push(<Reason key="appeal" title="Ask for the hold to end" label="Appeal the hold" ask="Why should it end now?" busy={busy} onSend={(text) => act('appeal', () => desk.appeal(me, id, text))} />);
  }
  if (me?.address === company.address) {
    if (open && !record.answeredAt) roles.push(<Reason key="answer" title="Answer the holder" label="Answer without a deal" ask="Your reason" busy={busy} onSend={(text) => act('answer', () => (freezeSwitch ? freezeSwitch.answer(me, desk.contract, id, text) : desk.answer(me, id, text)))} />);
    if (undecided) roles.push(button('Drop the claim and return the money', () => (freezeSwitch ? freezeSwitch.dropClaim(me, desk.contract, id) : desk.dropClaim(me, id))));
  }
  if (undecided && me?.address === deal!.terms.decider) {
    if (deal!.appealedAt) roles.push(<Reason key="reject" title="The holder has appealed" label="Reject the appeal" ask="Why the hold should stay" busy={busy} onSend={(text) => act('reject', () => desk.rejectAppeal(me, id, text))} />);
    roles.push(<Ruling key="rule" held={deal!.held} code={full.code} busy={busy} onRule={(amount, reason) => act('rule', () => desk.rule(me, id, amount, reason))} />);
    if (deal!.terms.until < deal!.terms.latest) roles.push(<Extension key="extend" until={deal!.terms.until} latest={deal!.terms.latest} busy={busy} onExtend={(until, reason) => act('extend', () => desk.extend(me, id, until, reason))} />);
  }

  return (
    <section className="actions">
      {forAnyone.length > 0 && <><h2>Anyone can do this</h2><p>No wallet needed. This site makes a throwaway test account to send it.</p>{forAnyone}</>}
      <h2>Are you part of this case?</h2>
      {!me && <SignIn people={mine} busy={busy} verb="Act as your" walletLabel="Connect Varial" onSign={(signer) => connect(setMe, signer)} />}
      {me && (roles.length > 0 ? roles : <p>This account has nothing to do here right now.</p>)}
      {me && <button className="text" disabled={busy} onClick={() => setMe(null)}>Act as someone else</button>}
    </section>
  );
}

function Reason({ title, label, ask, busy, onSend }: { title: string; label: string; ask: string; busy: boolean; onSend: (text: string) => void }) {
  const [text, setText] = useState('');
  const send = (e: FormEvent) => { e.preventDefault(); onSend(text.trim()); };
  return (
    <form className="stack" onSubmit={send}>
      <h3>{title}</h3>
      <label>{ask}<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} required /><small>Only a fingerprint of this goes on the public record. Keep a copy.</small></label>
      <button disabled={busy}>{label}</button>
    </form>
  );
}

function Extension({ until, latest, busy, onExtend }: { until: number; latest: number; busy: boolean; onExtend: (until: number, reason: string) => void }) {
  const [days, setDays] = useState(1);
  const [reason, setReason] = useState('');
  const send = (e: FormEvent) => { e.preventDefault(); onExtend(Math.min(until + days * DAY, latest), reason.trim()); };
  return (
    <form className="stack" onSubmit={send}>
      <h3>Give it more time</h3>
      <label>Hold for more days<input type="number" min={1} max={Math.ceil((latest - until) / DAY)} value={days} onChange={(e) => setDays(Number(e.target.value))} required />
        <small>Both sides agreed to a last possible date. It cannot go past that.</small></label>
      <label>Why it needs longer<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required /></label>
      <button className="plain" disabled={busy}>Extend the hold</button>
    </form>
  );
}

export function Ruling({ held, code, busy, onRule }: { held: bigint; code: string; busy: boolean; onRule: (toClaimant: bigint, reason: string) => void }) {
  const [amount, setAmount] = useState('0');
  const [reason, setReason] = useState('');
  let units: bigint | null = null;
  try { units = parseAmount(amount); } catch { units = null; }
  const valid = units !== null && units <= held;
  const send = (e: FormEvent) => { e.preventDefault(); if (valid) onRule(units!, reason.trim()); };
  return (
    <form className="stack" onSubmit={send}>
      <h3>End the dispute</h3>
      <label>Pay the claimant, in {code}<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!valid} required />
        <small>{valid ? `The holder gets the other ${formatAmount(held - units!)}.` : `Enter between 0 and ${formatAmount(held)}.`}</small></label>
      <label>Why this split<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required /></label>
      <button disabled={busy || !valid}>Rule on the dispute</button>
    </form>
  );
}
