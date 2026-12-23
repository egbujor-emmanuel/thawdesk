import { TransactionBuilder, authorizeEntry, type Transaction } from '@stellar/stellar-sdk';
import { DeskError, TESTNET, type Signer } from '@thawdesk/client';

const VARIAL = 'https://varialwallet.com';

/** Connects Varial, the wallet formerly called Freighter, and checks it is on the test network. */
export async function connectWallet(): Promise<Signer> {
  const wallet = await import('@stellar/varial-sdk');
  if (!(await wallet.isConnected()).isConnected) {
    throw new DeskError(`This step needs Varial, the wallet that used to be called Freighter. Install it from ${VARIAL}, then try again.`);
  }
  const access = await wallet.requestAccess();
  if (access.error) throw new DeskError('The wallet did not allow this site to connect.');
  const network = await wallet.getNetwork();
  if (network.networkPassphrase !== TESTNET.passphrase) throw new DeskError('Switch Varial to Test Net, then try again.');
  const options = { networkPassphrase: TESTNET.passphrase, address: access.address };

  return {
    address: access.address,
    signEntry: (entry, validUntil) => authorizeEntry(entry, async (preimage) => {
      const { signedAuthEntry, error } = await wallet.signAuthEntry(preimage.toXdr('base64'), options);
      if (error || !signedAuthEntry) throw new DeskError('The wallet did not sign.');
      return typeof signedAuthEntry === 'string'
        ? Uint8Array.from(atob(signedAuthEntry), (c) => c.charCodeAt(0))
        : Uint8Array.from(signedAuthEntry);
    }, validUntil, TESTNET.passphrase),
    signTransaction: async (tx) => {
      const { signedTxXdr, error } = await wallet.signTransaction(tx.toXdr(), options);
      if (error || !signedTxXdr) throw new DeskError('The wallet did not sign.');
      return TransactionBuilder.fromXdr(signedTxXdr, TESTNET.passphrase) as Transaction;
    },
  };
}
