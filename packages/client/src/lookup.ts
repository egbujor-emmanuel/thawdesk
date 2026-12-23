import { StrKey, extractBaseAddress } from '@stellar/stellar-sdk';
import { parseAmount } from './amount.ts';
import type { Network } from './config.ts';
import { DeskError } from './errors.ts';

export type HoldingState = 'free' | 'frozen';

export interface Holding {
  readonly code: string;
  readonly issuer: string;
  /** The company's own website, as it states it on-chain. */
  readonly domain: string | null;
  readonly balance: bigint;
  readonly state: HoldingState;
  readonly canBeFrozen: boolean;
  readonly canBeTakenBack: boolean;
}

export interface AccountReport {
  readonly address: string;
  readonly lumens: bigint;
  readonly holdings: readonly Holding[];
}

export interface AssetTotals {
  readonly accounts: number;
  readonly restrictedAccounts: number;
  readonly restrictedBalance: bigint;
}

interface RawBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
  is_authorized?: boolean;
  is_clawback_enabled?: boolean;
}

interface RawAccount {
  balances: RawBalance[];
  flags: { auth_revocable: boolean };
  home_domain?: string;
}

/** Accepts G and M addresses. Explains the ones it cannot use. */
export function readAddress(text: string): string {
  const address = text.trim();
  if (StrKey.isValidEd25519PublicKey(address)) return address;
  if (StrKey.isValidMed25519PublicKey(address)) return extractBaseAddress(address);
  if (StrKey.isValidContract(address)) {
    throw new DeskError('That is a contract address. Paste an account address, which starts with G.');
  }
  if (StrKey.isValidEd25519SecretSeed(address)) {
    throw new DeskError('That is a secret key. Never paste it anywhere. Use the address that starts with G.');
  }
  throw new DeskError('That is not a Stellar address. It should start with G and have 56 characters.');
}

async function getJson<T>(url: string, missing: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch (cause) {
    throw new DeskError('Could not reach Stellar. Check your connection and try again.', null, { cause });
  }
  if (response.status === 404) throw new DeskError(missing);
  if (response.status === 429) throw new DeskError('Stellar is limiting requests. Wait a minute and try again.');
  if (!response.ok) throw new DeskError(`Stellar answered with an error (${response.status}). Try again.`);
  return (await response.json()) as T;
}

export async function lookUp(network: Network, text: string): Promise<AccountReport> {
  const address = readAddress(text);
  const account = await getJson<RawAccount>(
    `${network.horizon}/accounts/${address}`,
    `This address has no account on Stellar's ${network.name} network.`,
  );
  const held = account.balances.filter((b) => b.asset_issuer && b.asset_code);
  const issuers = [...new Set(held.map((b) => b.asset_issuer!))];
  const companies = new Map(
    await Promise.all(
      issuers.map(async (id) => [id, await getJson<RawAccount>(`${network.horizon}/accounts/${id}`, 'A token company on this account no longer exists.')] as const),
    ),
  );
  const lumens = account.balances.find((b) => b.asset_type === 'native');
  return {
    address,
    lumens: parseAmount(lumens?.balance ?? '0'),
    holdings: held.map((b) => toHolding(b, companies.get(b.asset_issuer!)!)).sort(frozenThenLargest),
  };
}

function toHolding(raw: RawBalance, company: RawAccount): Holding {
  return {
    code: raw.asset_code!,
    issuer: raw.asset_issuer!,
    domain: company.home_domain || null,
    balance: parseAmount(raw.balance),
    state: raw.is_authorized === false ? 'frozen' : 'free',
    canBeFrozen: company.flags.auth_revocable,
    canBeTakenBack: raw.is_clawback_enabled === true,
  };
}

function frozenThenLargest(a: Holding, b: Holding): number {
  if (a.state !== b.state) return a.state === 'frozen' ? -1 : 1;
  if (a.balance === b.balance) return a.code.localeCompare(b.code);
  return a.balance > b.balance ? -1 : 1;
}

interface RawAsset {
  accounts: { authorized: number; authorized_to_maintain_liabilities: number; unauthorized: number };
  balances: { authorized_to_maintain_liabilities: string; unauthorized: string };
}

/** Live counts of how many accounts a company has restricted. */
export async function assetTotals(network: Network, code: string, issuer: string): Promise<AssetTotals> {
  const query = new URLSearchParams({ asset_code: code, asset_issuer: issuer });
  const page = await getJson<{ _embedded: { records: RawAsset[] } }>(`${network.horizon}/assets?${query}`, 'Unknown token.');
  const asset = page._embedded.records[0];
  if (!asset) throw new DeskError('Stellar has no record of this token.');
  const { accounts, balances } = asset;
  return {
    accounts: accounts.authorized + accounts.authorized_to_maintain_liabilities + accounts.unauthorized,
    restrictedAccounts: accounts.authorized_to_maintain_liabilities + accounts.unauthorized,
    restrictedBalance: parseAmount(balances.authorized_to_maintain_liabilities) + parseAmount(balances.unauthorized),
  };
}
