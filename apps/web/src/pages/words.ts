import {
  ANSWER_WINDOW_DAYS, DAY, formatAmount, share, type Case, type Company, type Deal, type EventName, type ListedCase, type Outcome, type Role, type TimedFreeze,
} from '@thawdesk/client';
import type { BlockState } from '../ice/scene.ts';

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

const ENDINGS: Record<Exclude<Outcome, 'Pending' | 'Ruled'>, string> = {
  Withdrawn: 'The holder withdrew this case.',
  Lifted: 'The company unfroze the account without a deal.',
  Expired: 'The time ran out, so the held money went back to the holder.',
  Dropped: 'The company gave the held money back early.',
};

/** One sentence on where the case stands. */
export function headline({ record, deal, code, unanswered, frozenNow }: FullCase): string {
  if (record.outcome === 'Ruled' && record.status === 'Closed') return `The decider gave ${formatAmount(deal!.awarded)} ${code} to the claimant and sent the other ${formatAmount(deal!.terms.amount - deal!.awarded)} back.`;
  if (record.status === 'Held' && record.outcome === 'Ruled') return `The decider ruled. ${formatAmount(deal!.held)} ${code} still has to be sent back to the holder.`;
  if (record.status === 'Held') return `${formatAmount(deal!.held)} ${code} is held. ${deal!.terms.amount < record.frozenBalance ? 'The rest was freed.' : 'All of it was in dispute.'}`;
  if (record.status === 'Closed') return record.outcome === 'Pending' || record.outcome === 'Ruled' ? 'This case is closed.' : ENDINGS[record.outcome];
  if (!frozenNow) return 'The account is no longer frozen, but nobody has put that on record.';
  if (unanswered) return 'The company did not answer within 7 days.';
  return record.answeredAt ? 'The company answered, but has not accepted a deal.' : 'Waiting for the company to answer.';
}

/** The ice as it should look now. */
export function blockOf({ record, deal, code, frozenNow }: FullCase): BlockState {
  const money = (n: bigint) => `${formatAmount(n)} ${code}`;
  const disputedShare = deal ? share(deal.terms.amount, record.frozenBalance) : 0;
  if (record.status === 'Held') return { amount: `${money(record.frozenBalance - deal!.terms.amount)} freed`, disputedShare, ice: 'disputed' };
  if (record.status === 'Open' || frozenNow) return { amount: money(record.frozenBalance), disputedShare, ice: frozenNow ? 'all' : 'none' };
  return { amount: `${money(record.frozenBalance - (deal?.awarded ?? 0n))} freed`, disputedShare, ice: 'none' };
}

/** How the company's side of the wait ended. Null where the page shows a date instead. */
export function answered({ record, deal, unanswered }: FullCase): string | null {
  if (record.answeredAt) return null;
  if (record.status === 'Open') return 'Not yet';
  if (record.outcome === 'Lifted') return unanswered ? 'By unfreezing the account, put on record after more than 7 days' : 'By unfreezing the account';
  return `${deal ? 'By accepting the offer' : 'Never'}${unanswered ? ', after more than 7 days of silence' : ''}`;
}

export const EVENTS: Record<EventName, string> = {
  opened: 'Case opened, freeze confirmed',
  answered: 'Company answered',
  settled: 'Offer accepted, the rest freed',
  extended: 'Decider extended the hold',
  appealed: 'Holder appealed',
  appeal_rejected: 'Decider rejected the appeal',
  ruled_on: 'Decider ruled',
  closed_case: 'Case closed',
  frozen_again: 'Holder frozen again',
};

/** What this case is waiting for, as it looks to this reader. `yours` puts it first. */
export function nextStep({ record, deal, roles, unanswered }: ListedCase, now: number): { yours: boolean; text: string; by?: number } {
  const mine = (role: Role) => roles.includes(role);
  if (record.status === 'Closed') return { yours: false, text: 'Closed' };
  if (record.status === 'Open') {
    const by = record.openedAt + ANSWER_WINDOW_DAYS * DAY;
    if (record.answeredAt) return { yours: false, text: 'The company answered. No deal yet' };
    if (unanswered) return { yours: mine('company'), text: 'Nothing on record from the company in 7 days' };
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
