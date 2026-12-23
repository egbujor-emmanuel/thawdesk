/** A problem a person can act on. `code` is the contract's own error number. */
export class DeskError extends Error {
  readonly code: number | null;

  constructor(message: string, code: number | null = null, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = 'DeskError';
  }
}

const CONTRACT_ERRORS: Readonly<Record<number, string>> = {
  1: 'There is no case with this number.',
  2: 'This token was not issued on Stellar itself, so its freeze cannot be checked.',
  3: 'This account is not frozen, so there is nothing to open a case about.',
  4: 'This account holds none of this token.',
  5: 'There is already an open case for this account and token.',
  6: 'The case has moved on, so this step is no longer possible.',
  7: 'The amount must be more than zero and no more than what is there.',
  8: 'Those dates do not work. A hold must end in the future, within the agreed maximum and 180 days.',
  9: 'The decider must be someone other than the company, the holder or the claimant.',
  10: 'The time limit has not passed yet.',
  11: 'The time to do this has passed.',
  12: 'An appeal has already been made for this hold period.',
  13: 'There is no appeal waiting for an answer.',
  14: 'The company has already answered.',
  15: 'The account is still frozen.',
  16: 'No deal has been signed for this case.',
};

/** Stellar's built-in token contract numbers its errors separately from ours. */
const TOKEN_ERRORS: Readonly<Record<number, string>> = {
  6: 'One of the accounts in this payment does not exist.',
  10: 'There is not enough of this token to pay that.',
  11: 'One of the accounts in this payment is frozen.',
  13: 'One of the accounts in this payment has not agreed to hold this token.',
};

export type RaisedBy = 'desk' | 'token';

/**
 * Turns a failed simulation into something readable, keeping the original.
 * Both contracts use small numbers, so the caller must say which one failed.
 */
export function explain(raw: string, raisedBy: RaisedBy = 'desk'): DeskError {
  const options = { cause: new Error(raw) };
  const code = /Error\(Contract, #(\d+)\)/.exec(raw)?.[1];
  if (code) {
    const fromDesk = raisedBy === 'desk';
    const known = (fromDesk ? CONTRACT_ERRORS : TOKEN_ERRORS)[Number(code)];
    if (known) return new DeskError(known, fromDesk ? Number(code) : null, options);
  }
  if (/Error\(Auth/.test(raw)) {
    return new DeskError('A required signature is missing or covers different terms.', null, options);
  }
  return new DeskError(`The network refused this: ${raw.split('\n')[0]}`, null, options);
}
