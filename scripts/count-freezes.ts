// Counts every balance on Stellar's live network that a token company has
// frozen, asset by asset, from Horizon's public list. Read-only.
//
//   npm run count-freezes      (about 1 request a second, so it takes a while)
import { mkdir, writeFile } from 'node:fs/promises';
import { MAINNET, formatAmount, parseAmount } from '@thawdesk/client';

interface Totals { authorized: string; authorized_to_maintain_liabilities: string; unauthorized: string }
interface Asset {
  asset_code: string;
  asset_issuer: string;
  accounts: Record<keyof Totals, number>;
  balances: Totals;
  flags: { auth_revocable: boolean; auth_clawback_enabled: boolean };
}
interface Page { _links: { next: { href: string } }; _embedded: { records: Asset[] } }

const PAUSE_MS = 700;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function read(url: string): Promise<Page> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) return (await response.json()) as Page;
      if (attempt === 6) throw new Error(`Horizon answered ${response.status} for ${url}`);
    } catch (error) {
      if (attempt === 6) throw error;
    }
    await wait(attempt * 10_000);
  }
}

const startedAt = new Date().toISOString();
const seen = { assets: 0, freezable: 0 };
const frozen: { code: string; issuer: string; accountsNotAuthorized: number; frozenBalance: string }[] = [];

let url = `${MAINNET.horizon}/assets?limit=200&order=asc`;
for (let page = 1; ; page += 1) {
  const { _embedded: { records }, _links } = await read(url);
  if (records.length === 0) break;
  for (const asset of records) {
    seen.assets += 1;
    if (asset.flags.auth_revocable) seen.freezable += 1;
    // A balance can only be here if the account was once allowed to hold it, so
    // accounts that were never approved, which hold nothing, do not count.
    const stuck = parseAmount(asset.balances.unauthorized) + parseAmount(asset.balances.authorized_to_maintain_liabilities);
    if (stuck > 0n) {
      frozen.push({
        code: asset.asset_code, issuer: asset.asset_issuer, frozenBalance: formatAmount(stuck),
        accountsNotAuthorized: asset.accounts.unauthorized + asset.accounts.authorized_to_maintain_liabilities,
      });
    }
  }
  if (page % 50 === 0) console.log(`${seen.assets} assets read, ${frozen.length} with frozen balances`);
  url = _links.next.href;
  await wait(PAUSE_MS);
}

await mkdir('evidence', { recursive: true });
const report = { source: `${MAINNET.horizon}/assets`, startedAt, finishedAt: new Date().toISOString(), ...seen, assetsWithFrozenBalances: frozen.length, frozen };
// Circle's own tokens, by the addresses it publishes at circle.com/.well-known/stellar.toml.
const CIRCLE = ['GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN', 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2'];
const { frozen: all, ...summary } = report;
await writeFile('evidence/mainnet-summary.json', `${JSON.stringify({ ...summary, circle: all.filter((f) => CIRCLE.includes(f.issuer)) }, null, 1)}\n`);
await writeFile('evidence/mainnet-freezes.json', `${JSON.stringify(report, null, 1)}\n`);
console.log(`Done. ${seen.assets} assets, ${seen.freezable} can be frozen, ${frozen.length} have frozen balances.`);
