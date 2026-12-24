import { Address, Asset, StrKey, extractBaseAddress, xdr } from '@stellar/stellar-sdk';
import { parseAmount } from './amount.ts';
import type { Network } from './config.ts';
import { DeskError } from './errors.ts';

export type HoldingState = 'free' | 'frozen';
/** Whether the company can freeze today, could turn that on later, or never can. */
export type Freezing = 'on' | 'off' | 'never';

const MOST_SHOWN = 60;
const AT_ONCE = 8;
/** The most Horizon returns at once. */
const HORIZON_PAGE = 200;
/** How far back to read an account's own history. */
const HISTORY_PAGES = 10;

export interface Holding {
  readonly code: string;
  readonly issuer: string;
  /** The company's own website, as it states it on-chain. */
  readonly domain: string | null;
  readonly balance: bigint;
  readonly state: HoldingState;
  readonly freezing: Freezing;
  readonly canBeTakenBack: boolean;
}

export interface AccountReport {
  readonly address: string;
  readonly lumens: bigint;
  /** Frozen first, then largest. Empty balances are left out. */
  readonly holdings: readonly Holding[];
  /** How many more there are beyond the ones listed. */
  readonly notShown: number;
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
  flags: { auth_revocable: boolean; auth_immutable: boolean };
  signers: { weight: number }[];
  home_domain?: string;
}

/** A closed company account. Whoever held its key could open it again. */
const CLOSED: RawAccount = { balances: [], flags: { auth_revocable: false, auth_immutable: false }, signers: [] };

class NotFound extends DeskError {}

/**
 * An address that money may be sent to. An M address is one customer of a
 * shared account, and that detail would be lost, so it is refused here.
 */
export function readPayee(text: string): string {
  if (StrKey.isValidMed25519PublicKey(text.trim())) {
    throw new DeskError('That address belongs to a shared account, usually at an exchange. A payment could not be matched to its owner. Ask for an address that starts with G.');
  }
  return readAddress(text);
}

/** Accepts G and M addresses. Explains the ones it cannot use. */
export function readAddress(text: string): string {
  const address = text.trim().toUpperCase();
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

/** Whether an account has agreed to hold a token and is not frozen for it. */
export async function canReceive(network: Network, address: string, code: string, issuer: string): Promise<boolean> {
  if (address === issuer) return true;
  try {
    const { balances } = await getJson<RawAccount>(`${network.horizon}/accounts/${address}`, '');
    return balances.some((b) => b.asset_code === code && b.asset_issuer === issuer && b.is_authorized !== false);
  } catch (error) {
    if (error instanceof NotFound) return false;
    throw error;
  }
}

/** Every token an account has issued, as contract addresses. */
export async function tokensIssuedBy(network: Network, address: string): Promise<string[]> {
  const codes: string[] = [];
  for (let cursor = ''; ;) {
    const query = new URLSearchParams({ asset_issuer: address, limit: String(HORIZON_PAGE), cursor });
    const { _embedded: { records } } = await getJson<{ _embedded: { records: { asset_code: string; paging_token: string }[] } }>(`${network.horizon}/assets?${query}`, '');
    codes.push(...records.map((r) => r.asset_code));
    if (records.length < HORIZON_PAGE) return codes.map((code) => new Asset(code, address).contractId(network.passphrase));
    cursor = records.at(-1)!.paging_token;
  }
}

interface RawOperation { type: string; paging_token: string; parameters?: { type: string; value: string }[] }

/**
 * The contracts an account called, most recent first, in its last 2,000
 * operations. Payments it received count too, so a busy account fills pages fast.
 */
export async function contractsCalledBy(network: Network, address: string): Promise<string[]> {
  const called = new Set<string>();
  try {
    for (let page = 0, cursor = ''; page < HISTORY_PAGES; page += 1) {
      const query = new URLSearchParams({ order: 'desc', limit: String(HORIZON_PAGE), cursor });
      const { _embedded: { records } } = await getJson<{ _embedded: { records: RawOperation[] } }>(`${network.horizon}/accounts/${address}/operations?${query}`, '');
      for (const contract of records.flatMap(contractIn)) called.add(contract);
      if (records.length < HORIZON_PAGE) break;
      cursor = records.at(-1)!.paging_token;
    }
    return [...called];
  } catch (error) {
    if (error instanceof NotFound) return [];
    throw error;
  }
}

function contractIn({ type, parameters }: RawOperation): string[] {
  const first = type === 'invoke_host_function' ? parameters?.[0] : undefined;
  return first?.type === 'Address' ? [Address.fromScVal(xdr.ScVal.fromXdr(first.value, 'base64')).toString()] : [];
}

async function getJson<T>(url: string, missing: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch (cause) {
    throw new DeskError('Could not reach Stellar. Check your connection and try again.', null, { cause });
  }
  if (response.status === 404) throw new NotFound(missing);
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
  const held = account.balances
    .filter((b) => b.asset_issuer && b.asset_code && parseAmount(b.balance) > 0n)
    .sort(frozenThenLargest);
  const shown = held.slice(0, MOST_SHOWN);
  const companies = await readCompanies(network, [...new Set(shown.map((b) => b.asset_issuer!))]);
  const lumens = account.balances.find((b) => b.asset_type === 'native');
  return {
    address,
    lumens: parseAmount(lumens?.balance ?? '0'),
    holdings: shown.map((b) => toHolding(b, companies.get(b.asset_issuer!)!)),
    notShown: held.length - shown.length,
  };
}

/** A few at a time, because some accounts hold hundreds of tokens. */
async function readCompanies(network: Network, ids: readonly string[]): Promise<ReadonlyMap<string, RawAccount>> {
  const found = new Map<string, RawAccount>();
  const queue = [...ids];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      found.set(id, await getJson<RawAccount>(`${network.horizon}/accounts/${id}`, '').catch((error: unknown) => {
        if (error instanceof NotFound) return CLOSED;
        throw error;
      }));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return found;
}

/**
 * A company that has not turned freezing on may still do so later, unless its
 * settings are locked for good or nobody holds a key to change them.
 */
function freezingBy({ flags, signers }: RawAccount): Freezing {
  if (flags.auth_revocable) return 'on';
  const nobodyCanSign = signers.length > 0 && signers.every((s) => s.weight === 0);
  return flags.auth_immutable || nobodyCanSign ? 'never' : 'off';
}

function toHolding(raw: RawBalance, company: RawAccount): Holding {
  return {
    code: raw.asset_code!,
    issuer: raw.asset_issuer!,
    domain: company.home_domain || null,
    balance: parseAmount(raw.balance),
    state: raw.is_authorized === false ? 'frozen' : 'free',
    freezing: freezingBy(company),
    canBeTakenBack: raw.is_clawback_enabled === true,
  };
}

function frozenThenLargest(a: RawBalance, b: RawBalance): number {
  const [aFrozen, bFrozen] = [a.is_authorized === false, b.is_authorized === false];
  if (aFrozen !== bFrozen) return aFrozen ? -1 : 1;
  const [left, right] = [parseAmount(a.balance), parseAmount(b.balance)];
  if (left === right) return a.asset_code!.localeCompare(b.asset_code!, 'en', { numeric: true });
  return left > right ? -1 : 1;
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
