import { Asset, AuthRevocableFlag, Keypair, Operation } from '@stellar/stellar-sdk';
import { Desk, TESTNET, keySigner, setFrozen } from '@thawdesk/client';

/** Real test-network accounts for the wallet test: a frozen holder with 500, and everyone else in the case. */
export async function people() {
  const desk = new Desk(TESTNET);
  const [company, holder, claimant, decider] = [Keypair.random(), Keypair.random(), Keypair.random(), Keypair.random()];
  const sign = (key: Keypair) => keySigner(key, TESTNET.passphrase);
  await desk.chain.rpc.fundAddress(company.publicKey());
  const asset = new Asset('TESTUSD', company.publicKey());
  const others = [holder, claimant, decider];
  await desk.chain.classic(sign(company), [
    Operation.setOptions({ setFlags: AuthRevocableFlag }),
    ...others.map((p) => Operation.createAccount({ destination: p.publicKey(), startingBalance: '20' })),
    ...others.map((p) => Operation.changeTrust({ asset, source: p.publicKey() })),
    Operation.payment({ asset, amount: '500', destination: holder.publicKey() }),
  ], [sign(company), ...others.map(sign)]);
  await desk.chain.invoke(sign(company), Operation.createStellarAssetContract({ asset }));
  await setFrozen(desk.chain, sign(company), asset.contractId(TESTNET.passphrase), holder.publicKey(), true);
  return { company, holder, claimant, decider };
}
