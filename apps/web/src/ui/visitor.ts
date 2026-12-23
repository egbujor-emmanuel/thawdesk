import { Keypair } from '@stellar/stellar-sdk';
import { TESTNET, keySigner, type Desk, type Signer } from '@thawdesk/client';

let visitor: Promise<Signer> | null = null;

/** Some steps may be done by anyone. This makes a throwaway test account to do them, so no wallet is needed. */
export function anyone(desk: Desk): Promise<Signer> {
  visitor ??= (async () => {
    const signer = keySigner(Keypair.random(), TESTNET.passphrase);
    await desk.chain.rpc.fundAddress(signer.address);
    return signer;
  })();
  visitor.catch(() => { visitor = null; });
  return visitor;
}
