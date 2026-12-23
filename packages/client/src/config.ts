import { Networks } from '@stellar/stellar-sdk';

export interface Network {
  readonly name: 'testnet' | 'mainnet';
  readonly passphrase: string;
  readonly horizon: string;
  readonly rpc: string | null;
  /** The deployed desk contract, or null where there is none. */
  readonly desk: string | null;
  /** The uploaded code of the timed freeze switch, for companies that opt in. */
  readonly switchCode: string | null;
}

export const TESTNET: Network = {
  name: 'testnet',
  passphrase: Networks.TESTNET,
  horizon: 'https://horizon-testnet.stellar.org',
  rpc: 'https://soroban-testnet.stellar.org',
  desk: 'CCYG4SBPEEF4E22EPTDZRCGSHQ4LH5J4P3Y7AVC235SV6BJP6NYQDHDZ',
  switchCode: '9da8eb04776b4da2a421a971024f61c38ca9afc8af7a44dc2634e85b26dd61d8',
};

/** Read-only: used to look up real balances. The desk is not deployed here. */
export const MAINNET: Network = {
  name: 'mainnet',
  passphrase: Networks.PUBLIC,
  horizon: 'https://horizon.stellar.org',
  rpc: null,
  desk: null,
  switchCode: null,
};

export const DAY = 86_400;
export const ANSWER_WINDOW_DAYS = 7;
export const LONGEST_HOLD_DAYS = 180;
