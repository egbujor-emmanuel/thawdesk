// Stands in for the Varial extension (formerly Freighter) in browser tests. It answers the same
// window messages, signing with throwaway test-network keys. Never shipped:
// nothing in src/ imports this file.
import { Keypair, TransactionBuilder, hash } from '@stellar/stellar-sdk';
import { TESTNET } from '@thawdesk/client';

let active: Keypair | null = null;

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

function answer(type: string, data: Record<string, string>, key: Keypair): object {
  switch (type) {
    case 'REQUEST_CONNECTION_STATUS': return { isConnected: true };
    case 'REQUEST_ALLOWED_STATUS': return { isAllowed: true };
    case 'REQUEST_ACCESS':
    case 'REQUEST_PUBLIC_KEY': return { publicKey: key.publicKey() };
    case 'REQUEST_NETWORK_DETAILS': return { networkDetails: { network: 'TESTNET', networkPassphrase: TESTNET.passphrase } };
    case 'SUBMIT_AUTH_ENTRY': return { signedAuthEntry: toBase64(key.sign(hash(fromBase64(data['entryXdr']!) as never))), signerAddress: key.publicKey() };
    case 'SUBMIT_TRANSACTION': {
      const tx = TransactionBuilder.fromXdr(data['transactionXdr']!, TESTNET.passphrase);
      tx.sign(key);
      return { signedTransaction: tx.toXdr(), signerAddress: key.publicKey() };
    }
    default: return { apiError: { code: -1, message: `The stand-in wallet does not handle ${type}` } };
  }
}

window.addEventListener('message', ({ data }) => {
  if (data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST' || !active) return;
  window.postMessage({ source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: data.messageId, ...answer(data.type, data, active) }, location.origin);
});

/** Chooses whose wallet the page sees. */
export function useWallet(key: Keypair) {
  active = key;
}
