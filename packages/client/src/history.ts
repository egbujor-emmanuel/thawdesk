import { nativeToScVal, scValToNative, type rpc as stellarRpc, type xdr } from '@stellar/stellar-sdk';
import { bytes, address, fromHex, toHex, type Case, type Desk } from './desk.ts';

/** What the desk announces, in its own words. */
export type EventName = 'opened' | 'answered' | 'settled' | 'extended' | 'appealed' | 'appeal_rejected' | 'ruled_on' | 'closed_case' | 'frozen_again';

export interface CaseEvent {
  readonly name: EventName;
  readonly tx: string;
  /** Unix seconds. */
  readonly at: number;
}

/** The most ledgers a public server searches in one request. */
const SEARCH = 10_000;
const AT_ONCE = 4;
/** Ledgers do not close at a perfectly even pace. */
const MARGIN = 500;

/** The library's own type leaves out the times. */
interface Health { oldestLedgerCloseTime: string; latestLedgerCloseTime: string }

/** Where to look for a case's events, or null if the server has forgotten that far back. */
export function ledgersToSearch(record: Pick<Case, 'openedAt' | 'closedAt'>, kept: { oldest: number; oldestAt: number; latest: number; latestAt: number }): [number, number][] {
  const pace = (kept.latestAt - kept.oldestAt) / Math.max(1, kept.latest - kept.oldest);
  const ledgerAt = (time: number) => Math.round(kept.latest - (kept.latestAt - time) / pace);
  const from = Math.max(kept.oldest + 1, ledgerAt(record.openedAt) - MARGIN);
  const to = Math.min(kept.latest, record.closedAt ? ledgerAt(record.closedAt) + MARGIN : kept.latest);
  const ranges: [number, number][] = [];
  for (let start = from; start <= to; start += SEARCH) ranges.push([start, Math.min(start + SEARCH, to + 1)]);
  return ranges;
}

/**
 * The transactions behind a case, oldest first. Public servers keep these for
 * about a week. The case itself lives in the contract and does not expire.
 */
export async function historyOf(desk: Desk, record: Case): Promise<CaseEvent[]> {
  const { rpc } = desk.chain;
  const health = await rpc.getHealth() as stellarRpc.Api.GetHealthResponse & Health;
  const ranges = ledgersToSearch(record, {
    oldest: health.oldestLedger, oldestAt: Number(health.oldestLedgerCloseTime), latest: health.latestLedger, latestAt: Number(health.latestLedgerCloseTime),
  });
  const text = (value: xdr.ScVal) => value.toXdr('base64');
  const filters = [{
    type: 'contract' as const,
    contractIds: [desk.contract],
    topics: [['*', text(bytes(fromHex(record.id)))], [text(nativeToScVal('opened', { type: 'symbol' })), text(address(record.token)), text(address(record.holder))]],
  }];
  const found: CaseEvent[] = [];
  for (let i = 0; i < ranges.length; i += AT_ONCE) {
    const pages = await Promise.all(ranges.slice(i, i + AT_ONCE).map(([startLedger, endLedger]) => rpc.getEvents({ startLedger, endLedger, filters })));
    for (const event of pages.flatMap((page) => page.events)) {
      const name = scValToNative(event.topic[0]!) as EventName;
      // The same holder may have opened other cases for this token.
      if (name === 'opened' && toHex((scValToNative(event.value) as { id: Uint8Array }).id) !== record.id) continue;
      found.push({ name, tx: event.txHash, at: Date.parse(event.ledgerClosedAt) / 1000 });
    }
  }
  return found;
}
