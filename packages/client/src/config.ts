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
  desk: 'CBX4PHTENKYCANRB3EVF2PXDYKJSUYQUINVZVOPAA7J7JAQIL7G4PHQO',
  switchCode: 'db453af64d97d5b735c6fc2d11159d7d55548ea920e4d163280a328854217806',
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
