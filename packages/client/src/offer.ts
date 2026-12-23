import { inspectAuthEntry, xdr } from '@stellar/stellar-sdk';
import type { Receipt } from './chain.ts';
import { ANSWER_WINDOW_DAYS, DAY } from './config.ts';
import { fingerprint, toHex, type Desk, type Terms } from './desk.ts';
import { DeskError } from './errors.ts';
import type { Signer } from './signer.ts';
import { FreezeSwitch } from './switch.ts';

/**
 * A deal signed by the holder and waiting for the company. The signature covers
 * the exact terms, so changing anything in the link makes it useless.
 */
export interface Offer {
  readonly caseId: string;
  readonly statement: string;
  readonly terms: Terms;
  /** The holder's signature, as Stellar encodes it. */
  readonly signed: string;
  readonly expiresAtLedger: number;
}

const SECONDS_PER_LEDGER = 5;
const VERSION = 1;

export async function signOffer(desk: Desk, holder: Signer, caseId: string, statement: string, terms: Terms): Promise<Offer> {
  // The company will pay the fee. Asking as the holder would fold their approval
  // into the transaction, leaving nothing to share.
  const entries = await desk.chain.entriesForAnyone(desk.settleOperation(caseId, terms));
  const mine = entries.find((entry) => inspectAuthEntry(entry).address === holder.address);
  if (!mine) throw new DeskError('This wallet is not the holder named in the case.');
  const expiresAtLedger = (await desk.chain.ledger()) + (ANSWER_WINDOW_DAYS * DAY) / SECONDS_PER_LEDGER;
  const signed = await holder.signEntry(mine, expiresAtLedger);
  return { caseId, statement, terms, signed: signed.toXdr('base64'), expiresAtLedger };
}

/** Adds the company's signature and sends. The company pays the fee. */
export async function acceptOffer(desk: Desk, company: Signer, offer: Offer): Promise<Receipt<string>> {
  const signed = xdr.SorobanAuthorizationEntry.fromXdr(offer.signed, 'base64');
  const { token, holder } = await desk.case(offer.caseId);
  const freezeSwitch = await FreezeSwitch.controlling(desk, token);
  const operation = freezeSwitch
    ? freezeSwitch.acceptOperation(desk.contract, offer.caseId, holder, offer.terms)
    : desk.settleOperation(offer.caseId, offer.terms);
  return desk.chain.invoke<string>(company, operation, [company], [signed]);
}

/** True if the text in the link is the text the holder put on record. */
export function statementMatches(offer: Offer, recorded: string): boolean {
  return toHex(fingerprint(offer.statement)) === recorded;
}

export function encodeOffer(offer: Offer): string {
  const { terms } = offer;
  const json = JSON.stringify([
    VERSION, offer.caseId, offer.statement, terms.amount.toString(), terms.until, terms.latest,
    terms.claimant, terms.decider, offer.signed, offer.expiresAtLedger,
  ]);
  return btoa(String.fromCharCode(...new TextEncoder().encode(json)))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decodeOffer(encoded: string): Offer {
  try {
    const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
    const parts: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    if (!Array.isArray(parts) || parts[0] !== VERSION || parts.length !== 10) throw new Error('unexpected shape');
    const text = (i: number): string => {
      if (typeof parts[i] !== 'string') throw new Error('expected text');
      return parts[i];
    };
    const whole = (i: number): number => {
      if (!Number.isSafeInteger(parts[i])) throw new Error('expected a whole number');
      return parts[i] as number;
    };
    return { 
      caseId: text(1),
      statement: text(2),
      terms: { amount: BigInt(text(3)), until: whole(4), latest: whole(5), claimant: text(6), decider: text(7) },
      signed: text(8),
      expiresAtLedger: whole(9),
    };
  } catch (cause) {
    throw new DeskError('This offer link is damaged. Ask for it to be sent again.', null, { cause });
  }
}
