import { Keypair, authorizeEntry, type Transaction, type xdr } from '@stellar/stellar-sdk';

/** Anything that can sign: a wallet, a hardware key, or a throwaway test key. */
export interface Signer {
  readonly address: string;
  signEntry(entry: xdr.SorobanAuthorizationEntry, validUntilLedger: number): Promise<xdr.SorobanAuthorizationEntry>;
  signTransaction(tx: Transaction): Promise<Transaction>;
}

export function keySigner(key: Keypair, passphrase: string): Signer {
  return {
    address: key.publicKey(),
    signEntry: (entry, validUntil) => authorizeEntry(entry, key, validUntil, passphrase),
    signTransaction: async (tx) => {
      tx.sign(key);
      return tx;
    },
  };
}
