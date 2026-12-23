import { StrKey, inspectAuthEntry, xdr } from '@stellar/stellar-sdk';
import { RefusedOnChain, type Receipt } from './chain.ts';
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
/** Anything later than the year 2100 is a damaged or hostile link. */
const FAR_FUTURE = 4_102_444_800;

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
  const { operation, signed } = await acceptance(desk, offer);
  return desk.chain.invoke<string>(company, operation, [company], [signed]);
}

/**
 * The whole deal as a transaction that lacks only the company's signatures.
 * Making it runs the deal in simulation, so this also proves that the holder's
 * signature is real, covers these terms, and would be accepted right now.
 *
 * A company with several signers passes the text around, then uses
 * `chain.submit`. Nothing else may be sent from its account in between.
 */
export async function prepareAcceptance(desk: Desk, company: string, offer: Offer, seconds = DAY): Promise<string> {
  const { operation, signed } = await acceptance(desk, offer);
  return (await desk.chain.prepare(company, operation, [], [signed], seconds)).toXdr();
}

/**
 * Tries to accept different terms from the ones the holder signed, and returns
 * the public record of the network refusing. For tests and demonstrations.
 */
export async function tryChangedTerms(desk: Desk, company: Signer, honest: Offer, changes: Partial<Terms>): Promise<Refusal> {
  const changed = await acceptance(desk, { ...honest, terms: { ...honest.terms, ...changes } });
  const reason = await desk.chain.prepare(company.address, changed.operation, [], [changed.signed]).then(() => null, (e: unknown) => e);
  if (reason === null) throw new Error('The changed terms were accepted, which should never happen.');
  if (!(reason instanceof DeskError) || !/signature/.test(reason.message)) throw reason;
  const { operation, signed } = await acceptance(desk, honest);
  const like = await desk.chain.prepare(company.address, operation, [], [signed]);
  const refusal: unknown = await desk.chain.sendRefused(company, changed.operation, [changed.signed], like).catch((e: unknown) => e);
  if (!(refusal instanceof RefusedOnChain)) throw refusal;
  return { hash: refusal.hash, reason: reason.message };
}

export interface Refusal {
  readonly hash: string;
  readonly reason: string;
}

async function acceptance(desk: Desk, offer: Offer) {
  const { token, holder } = await desk.case(offer.caseId);
  const freezeSwitch = await FreezeSwitch.controlling(desk, token);
  return {
    signed: signatureIn(offer, holder),
    operation: freezeSwitch
      ? freezeSwitch.acceptOperation(desk.contract, offer.caseId, holder, offer.terms)
      : desk.settleOperation(offer.caseId, offer.terms),
  };
}

function signatureIn(offer: Offer, holder: string): xdr.SorobanAuthorizationEntry {
  try {
    const entry = xdr.SorobanAuthorizationEntry.fromXdr(offer.signed, 'base64');
    if (inspectAuthEntry(entry).address === holder) return entry;
  } catch (cause) {
    throw new DeskError('The signature in this link is damaged. Ask for a new offer.', null, { cause });
  }
  throw new DeskError('This link was not signed by the frozen account holder. Do not accept it.');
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
      const n = parts[i];
      if (!Number.isSafeInteger(n) || (n as number) <= 0 || (n as number) > FAR_FUTURE) throw new Error('expected a sensible number');
      return n as number;
    };
    const who = (i: number): string => {
      if (!StrKey.isValidEd25519PublicKey(text(i)) && !StrKey.isValidContract(text(i))) throw new Error('expected an address');
      return text(i);
    };
    if (!/^[1-9]\d{0,29}$/.test(text(3)) || !/^[0-9a-f]{64}$/.test(text(1))) throw new Error('unexpected amount or case');
    return {
      caseId: text(1),
      statement: text(2),
      terms: { amount: BigInt(text(3)), until: whole(4), latest: whole(5), claimant: who(6), decider: who(7) },
      signed: text(8),
      expiresAtLedger: whole(9),
    };
  } catch (cause) {
    throw new DeskError('This offer link is damaged. Ask for it to be sent again.', null, { cause });
  }
}
