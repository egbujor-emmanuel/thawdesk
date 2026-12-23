import { Networks } from '@stellar/stellar-sdk';

export interface Network {
  readonly name: 'testnet' | 'mainnet';
  readonly passphrase: string;
  readonly horizon: string;
  readonly rpc: string | null;
  /** The deployed desk contract, or null where there is none. */
  readonly desk: string | null;
}

export const TESTNET: Network = {
  name: 'testnet',
  passphrase: Networks.TESTNET,
  horizon: 'https://horizon-testnet.stellar.org',
  rpc: 'https://soroban-testnet.stellar.org',
  desk: 'CCYG4SBPEEF4E22EPTDZRCGSHQ4LH5J4P3Y7AVC235SV6BJP6NYQDHDZ',
};

/** Read-only: used to look up real balances. The desk is not deployed here. */
export const MAINNET: Network = {
  name: 'mainnet',
  passphrase: Networks.PUBLIC,
  horizon: 'https://horizon.stellar.org',
  rpc: null,
  desk: null,
};

export const DAY = 86_400;
export const ANSWER_WINDOW_DAYS = 7;
export const LONGEST_HOLD_DAYS = 180;
