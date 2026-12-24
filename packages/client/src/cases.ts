import type { Case, Deal, Desk } from './desk.ts';
import { contractsCalledBy, tokensIssuedBy } from './lookup.ts';
import { FreezeSwitch, companyOf } from './switch.ts';

/** `issuer` made the token, but has since handed its controls to another account. */
export type Role = 'company' | 'issuer' | 'holder' | 'claimant' | 'decider';

export interface ListedCase {
  readonly record: Case;
  readonly deal: Deal | null;
  readonly code: string;
  /** The account that issued the token. Anyone can issue one called USDC. */
  readonly issuer: string;
  readonly unanswered: boolean;
  /** Every part this address plays in the case. */
  readonly roles: readonly Role[];
}

export interface CaseList {
  /** Newest first within each page. */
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
  const [issued, switched] = await Promise.all([tokensIssuedBy(desk.chain.network, address), tokensSwitchedTo(desk, address)]);
  const tokens = [...new Set([...issued, ...switched])];
  const lists = await inTurn([address, ...tokens], (who) => desk.casesOf(who, skip));
  const busy = tokens.filter((_, i) => lists[i + 1]!.length > 0);
  const companies = new Map(await inTurn(busy, async (token) => [token, (await companyOf(desk, token)).address] as const));
  const cases = await inTurn([...new Set(lists.flat())], async (id): Promise<ListedCase> => {
    const [record, deal, unanswered] = await Promise.all([desk.case(id), desk.deal(id), desk.unanswered(id)]);
    return { record, deal, unanswered, ...await desk.tokenAsset(record.token), roles: rolesOf(address, companies, record, deal) };
  });
  return { cases: cases.sort((a, b) => b.record.openedAt - a.record.openedAt), more: lists.some((ids) => ids.length === PAGE) };
}

/** `companies` maps each token this address issued or runs to the account that runs it now. */
export function rolesOf(address: string, companies: ReadonlyMap<string, string>, record: Case, deal: Deal | null): Role[] {
  const company = companies.get(record.token);
  const parts: [Role, boolean][] = [
    ['company', company === address],
    ['issuer', company !== undefined && company !== address],
    ['holder', record.holder === address],
    ['claimant', deal?.terms.claimant === address],
    ['decider', deal?.terms.decider === address],
  ];
  return parts.filter(([, mine]) => mine).map(([role]) => role);
}

/**
 * Tokens this account runs through a timed switch without having issued them.
 * Taking over a switch is itself a call to it, so the account's own history
 * leads there.
 */
async function tokensSwitchedTo(desk: Desk, address: string): Promise<string[]> {
  const called = await contractsCalledBy(desk.chain.network, address);
  const tokens = await inTurn(called.filter((contract) => contract !== desk.contract), async (contract) => {
    if ((await desk.chain.codeOf(contract)) !== desk.chain.network.switchCode) return [];
    const { token, company } = await new FreezeSwitch(desk.chain, contract).rules();
    return company === address ? [token] : [];
  });
  return tokens.flat();
}

/** A few at a time, to be fair to the public servers. */
async function inTurn<A, B>(items: readonly A[], work: (item: A) => Promise<B>): Promise<B[]> {
  const results: B[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) {
    results.push(...await Promise.all(items.slice(i, i + AT_ONCE).map(work)));
  }
  return results;
}
