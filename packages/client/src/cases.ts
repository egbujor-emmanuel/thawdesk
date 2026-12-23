import type { Case, Deal, Desk } from './desk.ts';
import { tokensIssuedBy } from './lookup.ts';

export type Role = 'company' | 'holder' | 'claimant' | 'decider';

export interface ListedCase {
  readonly record: Case;
  readonly deal: Deal | null;
  readonly code: string;
  readonly unanswered: boolean;
  /** Every part this address plays in the case. */
  readonly roles: readonly Role[];
}

export interface CaseList {
  /** Newest first. */
  readonly cases: readonly ListedCase[];
  /** True if there are older ones. Ask again with a larger `skip`. */
  readonly more: boolean;
}

const PAGE = 20;
const AT_ONCE = 4;

/**
 * Every case an account is part of, whatever its part. Read from the contract,
 * so nobody has to keep a list or a server.
 */
export async function casesFor(desk: Desk, address: string, skip = 0): Promise<CaseList> {
  const tokens = await tokensIssuedBy(desk.chain.network, address);
  const lists = await inTurn([address, ...tokens], (who) => desk.casesOf(who, skip));
  const cases = await inTurn([...new Set(lists.flat())], async (id): Promise<ListedCase> => {
    const [record, deal, unanswered] = await Promise.all([desk.case(id), desk.deal(id), desk.unanswered(id)]);
    return { record, deal, unanswered, code: await desk.tokenCode(record.token), roles: rolesOf(address, tokens, record, deal) };
  });
  return { cases: cases.sort((a, b) => b.record.openedAt - a.record.openedAt), more: lists.some((ids) => ids.length === PAGE) };
}

export function rolesOf(address: string, tokens: readonly string[], record: Case, deal: Deal | null): Role[] {
  const parts: [Role, boolean][] = [
    ['company', tokens.includes(record.token)],
    ['holder', record.holder === address],
    ['claimant', deal?.terms.claimant === address],
    ['decider', deal?.terms.decider === address],
  ];
  return parts.filter(([, mine]) => mine).map(([role]) => role);
}

/** A few at a time, to be fair to the public servers. */
async function inTurn<A, B>(items: readonly A[], work: (item: A) => Promise<B>): Promise<B[]> {
  const results: B[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) {
    results.push(...await Promise.all(items.slice(i, i + AT_ONCE).map(work)));
  }
  return results;
}
