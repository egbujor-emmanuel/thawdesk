import { Address, Operation, hash, nativeToScVal, type xdr } from '@stellar/stellar-sdk';
import { Chain, type Receipt } from './chain.ts';
import type { Network } from './config.ts';
import { DeskError } from './errors.ts';
import type { Signer } from './signer.ts';

export interface Terms {
  readonly amount: bigint;
  /** Unix seconds. */
  readonly until: number;
  readonly latest: number;
  readonly claimant: string;
  readonly decider: string;
}

export type Status = 'Open' | 'Held' | 'Closed';
export type Outcome = 'Pending' | 'Withdrawn' | 'Lifted' | 'Expired' | 'Dropped' | 'Ruled';

export interface Case {
  readonly id: string;
  readonly token: string;
  readonly holder: string;
  readonly status: Status;
  readonly outcome: Outcome;
  readonly statement: string;
  readonly frozenBalance: bigint;
  readonly openedAt: number;
  readonly answeredAt: number | null;
  /** When a deal, a lift or a withdrawal ended the wait for an answer. */
  readonly settledAt: number | null;
  readonly closedAt: number | null;
}

export interface Deal {
  readonly terms: Terms;
  readonly vault: string;
  readonly held: bigint;
  readonly appealedAt: number | null;
  /** One appeal is allowed per hold period. */
  readonly appealUsed: boolean;
  readonly refrozenAt: number | null;
  /** What a ruling gave the claimant. */
  readonly awarded: bigint;
}

export const address = (a: string) => new Address(a).toScVal();
export const bytes = (b: Uint8Array) => nativeToScVal(b, { type: 'bytes' });
export const seconds = (n: number) => nativeToScVal(BigInt(n), { type: 'u64' });
export const units = (n: bigint) => nativeToScVal(n, { type: 'i128' });
export const orNull = (n: bigint) => (n === 0n ? null : Number(n));

export const toHex = (b: Uint8Array) => Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
export const fromHex = (text: string) => {
  if (!/^[0-9a-f]{64}$/i.test(text)) throw new DeskError('A case number has 64 letters and digits.');
  return Uint8Array.from(text.match(/../g)!, (pair) => Number.parseInt(pair, 16));
};
export const fingerprint = (text: string): Uint8Array => hash(new TextEncoder().encode(text) as never);

export function termsVal(t: Terms): xdr.ScVal {
  const symbol = ['symbol', null] as const;
  return nativeToScVal(
    { amount: units(t.amount), claimant: address(t.claimant), decider: address(t.decider), latest: seconds(t.latest), until: seconds(t.until) },
    { type: { amount: symbol, claimant: symbol, decider: symbol, latest: symbol, until: symbol } } as never,
  );
}

/** Every step of a case. Each write returns the transaction that proves it. */
export class Desk {
  readonly chain: Chain;
  readonly contract: string;

  constructor(network: Network) {
    if (!network.desk) throw new DeskError(`Thawdesk is not deployed on ${network.name}.`);
    this.chain = new Chain(network);
    this.contract = network.desk;
  }

  private call(name: string, ...args: xdr.ScVal[]) {
    return Operation.invokeContractFunction({ contract: this.contract, function: name, args });
  }

  /** Returns the case number. Only the statement's fingerprint goes on-chain. */
  async open(holder: Signer, token: string, statement: string): Promise<Receipt<string>> {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const op = this.call('open', address(token), address(holder.address), bytes(salt), bytes(fingerprint(statement)));
    const { hash: tx, value } = await this.chain.invoke<Uint8Array>(holder, op, [holder]);
    return { hash: tx, value: toHex(value) };
  }

  /** Opens a case, or picks up one opened earlier with the same statement. */
  async openOrResume(holder: Signer, token: string, statement: string): Promise<{ id: string; opened: Receipt | null }> {
    const active = await this.activeCase(token, holder.address);
    if (!active) {
      const opened = await this.open(holder, token, statement);
      return { id: opened.value, opened };
    }
    const { statement: recorded } = await this.case(active);
    if (recorded !== toHex(fingerprint(statement))) {
      throw new DeskError('You already have an open case for this balance, with a different statement. Type that statement exactly, or withdraw the case first.');
    }
    return { id: active, opened: null };
  }

  settleOperation(id: string, terms: Terms) {
    return this.call('settle', bytes(fromHex(id)), termsVal(terms));
  }

  answer(company: Signer, id: string, reason: string) {
    return this.chain.invoke(company, this.call('answer', bytes(fromHex(id)), bytes(fingerprint(reason))), [company]);
  }

  withdraw(holder: Signer, id: string) {
    return this.chain.invoke(holder, this.call('withdraw', bytes(fromHex(id))), [holder]);
  }

  /** Anyone can pay for this one. */
  release(payer: Signer, id: string) {
    return this.chain.invoke(payer, this.call('release', bytes(fromHex(id))));
  }

  dropClaim(company: Signer, id: string) {
    return this.chain.invoke(company, this.call('drop_claim', bytes(fromHex(id))), [company]);
  }

  rule(decider: Signer, id: string, toClaimant: bigint, reason: string) {
    return this.chain.invoke(decider, this.call('rule', bytes(fromHex(id)), units(toClaimant), bytes(fingerprint(reason))), [decider]);
  }

  extend(decider: Signer, id: string, until: number, reason: string) {
    return this.chain.invoke(decider, this.call('extend', bytes(fromHex(id)), seconds(until), bytes(fingerprint(reason))), [decider]);
  }

  appeal(holder: Signer, id: string, grounds: string) {
    return this.chain.invoke(holder, this.call('appeal', bytes(fromHex(id)), bytes(fingerprint(grounds))), [holder]);
  }

  rejectAppeal(decider: Signer, id: string, reason: string) {
    return this.chain.invoke(decider, this.call('reject_appeal', bytes(fromHex(id)), bytes(fingerprint(reason))), [decider]);
  }

  reportRefreeze(payer: Signer, id: string) {
    return this.chain.invoke(payer, this.call('report_refreeze', bytes(fromHex(id))));
  }

  noteLifted(payer: Signer, id: string) {
    return this.chain.invoke(payer, this.call('note_lifted', bytes(fromHex(id))));
  }

  async case(id: string): Promise<Case> {
    const raw = await this.chain.read<Record<string, never>>(this.call('case', bytes(fromHex(id))));
    return {
      id,
      token: raw['token']!,
      holder: raw['holder']!,
      status: raw['status']![0],
      outcome: raw['outcome']![0],
      statement: toHex(raw['statement']!),
      frozenBalance: raw['frozen_balance']!,
      openedAt: Number(raw['opened_at']),
      answeredAt: orNull(raw['answered_at']!),
      settledAt: orNull(raw['settled_at']!),
      closedAt: orNull(raw['closed_at']!),
    };
  }

  /** Null until both sides have signed. */
  async deal(id: string): Promise<Deal | null> {
    const NO_DEAL = 16;
    try {
      const raw = await this.chain.read<Record<string, never>>(this.call('deal', bytes(fromHex(id))));
      const terms = raw['terms']! as Record<string, never>;
      return {
        terms: {
          amount: terms['amount']!, claimant: terms['claimant']!, decider: terms['decider']!,
          until: Number(terms['until']), latest: Number(terms['latest']),
        },
        vault: raw['vault']!,
        held: raw['held']!,
        appealedAt: orNull(raw['appealed_at']!),
        appealUsed: raw['appeal_used']!,
        refrozenAt: orNull(raw['refrozen_at']!),
        awarded: raw['awarded']!,
      };
    } catch (error) {
      if (error instanceof DeskError && error.code === NO_DEAL) return null;
      throw error;
    }
  }

  /**
   * True if nothing was put on record within 7 days: no answer, no deal, and
   * no note that the freeze was lifted. The contract cannot see a freeze being
   * lifted until someone notes it.
   */
  unanswered(id: string): Promise<boolean> {
    return this.chain.read(this.call('unanswered', bytes(fromHex(id))));
  }

  activeCase(token: string, holder: string): Promise<string | null> {
    return this.chain.read<Uint8Array | null>(this.call('active_case', address(token), address(holder))).then((id) => (id ? toHex(id) : null));
  }

  /** The cases that name an address, newest first, 20 at a time. For a company, ask about its token. */
  casesOf(who: string, skip = 0): Promise<string[]> {
    return this.chain.read<Uint8Array[]>(this.call('cases_of', address(who), nativeToScVal(skip, { type: 'u32' }))).then((ids) => ids.map(toHex));
  }

  private readToken<T>(token: string, name: string, ...args: xdr.ScVal[]): Promise<T> {
    return this.chain.read<T>(Operation.invokeContractFunction({ contract: token, function: name, args }));
  }

  /** The token's short name, such as USDC. */
  tokenCode(token: string): Promise<string> {
    return this.readToken(token, 'symbol');
  }

  /** Stellar's own token contract is named "USDC:G...", after the asset behind it. */
  async tokenAsset(token: string): Promise<{ code: string; issuer: string }> {
    const [code = '', issuer = ''] = (await this.readToken<string>(token, 'name')).split(':');
    return { code, issuer };
  }

  async isFrozen(token: string, who: string): Promise<boolean> {
    return !(await this.readToken<boolean>(token, 'authorized', address(who)));
  }

  balanceOf(token: string, who: string): Promise<bigint> {
    return this.readToken(token, 'balance', address(who));
  }

  /** Whoever holds the freeze button: the company itself, or its timed switch. */
  controllerOf(token: string): Promise<string> {
    return this.readToken(token, 'admin');
  }
}
