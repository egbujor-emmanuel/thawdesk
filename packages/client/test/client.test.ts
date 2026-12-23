import { xdr } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  DeskError, MAINNET, whoRaised, decodeOffer, encodeOffer, explain, fingerprint, formatAmount, lookUp, parseAmount, readAddress, share, statementMatches, toHex, type Offer,
} from '../src/index.ts';

const USDC = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const HOLDER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

describe('amounts', () => {
  test.each([['50', 500_000_000n], ['49.99', 499_900_000n], ['0.0000001', 1n], ['1,000.5', 10_005_000_000n], ['79,950', 799_500_000_000n], ['1,234,567', 12_345_670_000_000n]])(
    'reads %s', (text, units) => expect(parseAmount(text)).toBe(units));
  test.each(['', '-5', 'abc', '1.12345678', '1e5', '.5'])('refuses "%s"', (text) => expect(() => parseAmount(text)).toThrow());
  // Many people write a decimal comma. Dropping it would turn 49,99 into 4,999.
  test.each(['49,99', '1,00', '1,0000', ',5', '1.000,50', '12,34,567', '1,000,'])('asks again rather than guess "%s"', (text) => {
    expect(() => parseAmount(text)).toThrow(/dot for cents/);
  });
  test('never hides small amounts', () => {
    expect(formatAmount(799_500_000_000n)).toBe('79,950');
    expect(formatAmount(1n)).toBe('0.0000001');
    expect(formatAmount(499_900_000n)).toBe('49.99');
    expect(formatAmount(505_000_000n)).toBe('50.50');
  });
  test('draws $50 of $80,000 to scale', () => expect(share(50n, 80_000n)).toBe(0.000625));
});

describe('addresses', () => {
  test('accepts an account address with stray spaces', () => expect(readAddress(` ${USDC}\n`)).toBe(USDC));
  test('accepts an address typed in lower case', () => expect(readAddress(USDC.toLowerCase())).toBe(USDC));
  test('warns about a secret key instead of using it', () => {
    expect(() => readAddress('SBCVMMCBEDB64TVJZFYJOJAERZC4YVVUOE6SYR2Y76CBTENGUSGWRRVO')).toThrow(/secret key/);
  });
  test('explains contract addresses and typos', () => {
    expect(() => readAddress('CCYG4SBPEEF4E22EPTDZRCGSHQ4LH5J4P3Y7AVC235SV6BJP6NYQDHDZ')).toThrow(/contract address/);
    expect(() => readAddress(USDC.replace('A5', 'A6'))).toThrow(/not a Stellar address/);
  });
});

describe('lookup', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: unknown, status = 200) => ({ ok: status === 200, status, json: async () => body });

  test('puts frozen money first and says who can freeze or take it back', async () => {
    const line = (code: string, balance: string, authorized: boolean, clawback: boolean) => ({
      asset_type: 'credit_alphanum4', asset_code: code, asset_issuer: USDC, balance, is_authorized: authorized, is_clawback_enabled: clawback,
    });
    vi.stubGlobal('fetch', async (url: string) => url.endsWith(USDC)
      ? reply({ balances: [], flags: { auth_revocable: true, auth_immutable: false }, signers: [{ weight: 1 }], home_domain: 'circle.com' })
      : reply({ balances: [line('BIG', '900', true, true), line('ICE', '5', false, false), { asset_type: 'native', balance: '12.5' }], flags: { auth_revocable: false } }));
    const report = await lookUp(MAINNET, HOLDER);
    expect(report.lumens).toBe(125_000_000n);
    expect(report.holdings.map((h) => [h.code, h.state, h.freezing, h.canBeTakenBack, h.domain])).toEqual([
      ['ICE', 'frozen', 'on', false, 'circle.com'],
      ['BIG', 'free', 'on', true, 'circle.com'],
    ]);
  });

  const holderOf = (count: number, balance = '1') => ({
    flags: {}, signers: [], balances: Array.from({ length: count }, (_, i) => ({ asset_type: 'credit_alphanum4', asset_code: `T${i}`, asset_issuer: `issuer${i}`, balance, is_authorized: true })),
  });

  test('only calls freezing impossible when the company can never turn it on', async () => {
    const companies = [
      { flags: { auth_revocable: false, auth_immutable: false }, signers: [{ weight: 1 }] },
      { flags: { auth_revocable: false, auth_immutable: true }, signers: [{ weight: 1 }] },
      { flags: { auth_revocable: false, auth_immutable: false }, signers: [{ weight: 0 }] },
      null,
    ];
    vi.stubGlobal('fetch', async (url: string) => {
      const at = /issuer(\d)$/.exec(url)?.[1];
      if (at === undefined) return reply(holderOf(4));
      const company = companies[Number(at)];
      return company ? reply(company) : reply({}, 404);
    });
    const { holdings } = await lookUp(MAINNET, HOLDER);
    expect(holdings.map((h) => h.freezing)).toEqual(['off', 'never', 'never', 'off']);
  });

  test('an account full of tokens does not flood the network', async () => {
    let [open, most, calls] = [0, 0, 0];
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.includes('issuer')) return reply(holderOf(380));
      calls += 1;
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open -= 1;
      return reply({ flags: { auth_revocable: true }, signers: [{ weight: 1 }] });
    });
    const report = await lookUp(MAINNET, HOLDER);
    expect(most).toBeLessThanOrEqual(8);
    expect(calls).toBe(60);
    expect([report.holdings.length, report.notShown]).toEqual([60, 320]);
  });

  test('leaves out tokens with nothing in them', async () => {
    vi.stubGlobal('fetch', async () => reply(holderOf(3, '0.0000000')));
    expect((await lookUp(MAINNET, HOLDER)).holdings).toEqual([]);
  });

  test('a failed lookup is an error, never an empty account', async () => {
    vi.stubGlobal('fetch', async () => reply({}, 404));
    await expect(lookUp(MAINNET, HOLDER)).rejects.toThrow(/no account/);
    vi.stubGlobal('fetch', async () => reply({}, 429));
    await expect(lookUp(MAINNET, HOLDER)).rejects.toThrow(/limiting/);
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
    await expect(lookUp(MAINNET, HOLDER)).rejects.toThrow(/Could not reach/);
  });
});

describe('offer links', () => {
  const offer: Offer = {
    caseId: 'ab'.repeat(32), statement: 'Order 1182 — café, 50 €', signed: 'AAAA', expiresAtLedger: 6_500_000,
    terms: { amount: 500_000_000n, until: 1_800_000_000, latest: 1_800_086_400, claimant: HOLDER, decider: USDC },
  };
  test('survive the trip, including accents', () => {
    const link = encodeOffer(offer);
    expect(link).toMatch(/^[\w-]+$/);
    expect(decodeOffer(link)).toEqual(offer);
  });
  test('damaged links are refused', () => {
    for (const bad of ['', '%%%', encodeOffer(offer).slice(0, 40), btoa('[2]'), btoa('{}')]) {
      expect(() => decodeOffer(bad)).toThrow(DeskError);
    }
  });
  test('a swapped statement is noticed', () => {
    const recorded = toHex(fingerprint(offer.statement));
    expect(statementMatches(offer, recorded)).toBe(true);
    expect(statementMatches({ ...offer, statement: 'Something else' }, recorded)).toBe(false);
  });
});

describe('errors', () => {
  test('contract refusals become plain words and keep the original', () => {
    const error = explain('HostError: Error(Contract, #3)\n\nEvent log…');
    expect([error.code, error.message]).toEqual([3, expect.stringContaining('not frozen')]);
    expect((error.cause as Error).message).toContain('#3');
  });
  test('the same number means something else when the token raised it', () => {
    const raw = 'HostError: Error(Contract, #11)';
    expect(explain(raw, 'desk').message).toMatch(/time to do this has passed/);
    expect(explain(raw, 'token').message).toMatch(/frozen/);
    expect(explain(raw, 'token').code).toBeNull();
    expect(explain('HostError: Error(Contract, #2)', 'switch').message).toMatch(/must end/);
  });
  test('tells the desk and the token apart from the network events', () => {
    // Recorded on testnet from a release of a case that does not exist, on this desk.
    const recordedDesk = 'CCYG4SBPEEF4E22EPTDZRCGSHQ4LH5J4P3Y7AVC235SV6BJP6NYQDHDZ';
    const recorded = 'AAAAAAAAAAAAAAABsG5ILyELwmtEfMeYiNI8OLP1PH7x8FRa32VfBS/zcQEAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAAAAAABAAAADgAAADZlc2NhbGF0aW5nIE9rKFNjRXJyb3JUeXBlOjpDb250cmFjdCkgZnJhbWUtZXhpdCB0byBFcnIAAA==';
    const event = xdr.DiagnosticEvent.fromXdr(recorded, 'base64');
    expect(whoRaised([event], new Map([[recordedDesk, 'desk']]))).toBe('desk');
    expect(whoRaised([event], new Map([[recordedDesk, 'switch']]))).toBe('switch');
    expect(whoRaised([event], new Map())).toBe('token');
  });
  test('a missing signature is named as such', () => expect(explain('HostError: Error(Auth, InvalidAction)').message).toMatch(/signature/));
});
