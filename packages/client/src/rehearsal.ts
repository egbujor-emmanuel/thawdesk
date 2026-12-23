import { Address, Asset, AuthRevocableFlag, Keypair, Operation, nativeToScVal } from '@stellar/stellar-sdk';
import { formatAmount } from './amount.ts';
import type { Chain, Receipt } from './chain.ts';
import { DeskError } from './errors.ts';
import { keySigner, type Signer } from './signer.ts';

/**
 * A throwaway company, holder and token on the test network, set up the way
 * USDC is on Stellar: the company can freeze, but cannot take money back.
 * Keep `keys` to act as these people again later. They hold nothing of value.
 */
export interface Rehearsal {
  readonly keys: RehearsalKeys;
  readonly company: Signer;
  readonly holder: Signer;
  readonly supplier: Signer;
  readonly claimant: Signer;
  readonly decider: Signer;
  readonly asset: Asset;
  readonly token: string;
  readonly setup: Receipt;
}

export const PARTS = ['company', 'holder', 'supplier', 'claimant', 'decider'] as const;
export type Part = (typeof PARTS)[number];
export type RehearsalKeys = Readonly<Record<Part, string>>;

const FEE_MONEY = '20';
const plain = (units: bigint) => formatAmount(units).replaceAll(',', '');

export async function rehearse(chain: Chain, balance: bigint): Promise<Rehearsal> {
  const { network } = chain;
  if (network.name !== 'testnet') throw new DeskError('Test money only exists on the test network.');
  const secret = () => Keypair.random().secret();
  const keys = { company: secret(), holder: secret(), supplier: secret(), claimant: secret(), decider: secret() };
  const people = peopleFrom(chain, keys);
  const { company, holder, supplier, claimant, decider, asset } = people;
  await chain.rpc.fundAddress(company.address);

  const others = [holder, supplier, claimant, decider];
  const setup = await chain.classic(company, [
    Operation.setOptions({ setFlags: AuthRevocableFlag }),
    ...others.map((p) => Operation.createAccount({ destination: p.address, startingBalance: FEE_MONEY })),
    ...others.map((p) => Operation.changeTrust({ asset, source: p.address })),
    Operation.payment({ asset, amount: plain(balance), destination: holder.address }),
  ], [company, ...others]);
  await chain.invoke(company, Operation.createStellarAssetContract({ asset }));
  return { ...people, setup };
}

/** The same test people as before, from their saved keys. */
export function peopleFrom({ network }: Chain, keys: RehearsalKeys): Omit<Rehearsal, 'setup'> {
  if (network.name !== 'testnet') throw new DeskError('Test money only exists on the test network.');
  const person = (part: Part) => keySigner(Keypair.fromSecret(keys[part]), network.passphrase);
  const asset = new Asset('TESTUSD', Keypair.fromSecret(keys.company).publicKey());
  return {
    keys, asset, token: asset.contractId(network.passphrase),
    company: person('company'), holder: person('holder'), supplier: person('supplier'), claimant: person('claimant'), decider: person('decider'),
  };
}

/** What the company's freeze button does. Works on vaults as well as people. */
export function setFrozen(chain: Chain, company: Signer, token: string, who: string, frozen: boolean): Promise<Receipt> {
  const op = Operation.invokeContractFunction({ contract: token, function: 'set_authorized', args: [new Address(who).toScVal(), nativeToScVal(!frozen)] });
  return chain.invoke(company, op, [company]);
}

export function pay(chain: Chain, from: Signer, to: string, asset: Asset, amount: bigint): Promise<Receipt> {
  return chain.classic(from, [Operation.payment({ asset, amount: plain(amount), destination: to })], [from]);
}
