import { Account, Keypair, Operation, TransactionBuilder, inspectAuthEntry, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  Desk, TESTNET, acceptOffer, canReceive, casesFor, decodeOffer, encodeOffer, keySigner, prepareAcceptance, readPayee, rolesOf, signOffer,
  type Case, type Deal, type Offer, type Terms,
} from '../src/index.ts';

type Signer = ReturnType<typeof keySigner>;
/** The same five people every time, so a failure can be repeated. */
const person = (n: number): Signer => keySigner(Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(n) as never), TESTNET.passphrase);
const [holder, company, claimant, decider, stranger] = [person(1), person(2), person(3), person(4), person(5)];
const TOKEN = TESTNET.desk!;
const ID = 'ab'.repeat(32);
const terms: Terms = { amount: 500_000_000n, until: 1_800_000_000, latest: 1_800_086_400, claimant: claimant.address, decider: decider.address };
const record: Case = {
  id: ID, token: TOKEN, holder: holder.address, status: 'Open', outcome: 'Pending', statement: '', frozenBalance: 8n, openedAt: 1, answeredAt: null, settledAt: null, closedAt: null,
};

/** What the network asks this address to sign. */
function entryFor(desk: Desk, who: string) {
  const { func } = xdrOf(desk.settleOperation(ID, terms));
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
      address: nativeToScVal(who, { type: 'address' }).value as never, nonce: 7n, signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid(),
    })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(func.value as never), subInvocations: [],
    }),
  });
}
function xdrOf(op: ReturnType<typeof Operation.invokeContractFunction>) {
  const tx = new TransactionBuilder(new Account(holder.address, '0'), { fee: '100', networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(30).build();
  return tx.operations[0] as unknown as { func: { value: unknown } };
}

const unsent = () => new TransactionBuilder(new Account(company.address, '0'), { fee: '100', networkPassphrase: TESTNET.passphrase })
  .addOperation(Operation.bumpSequence({ bumpTo: '0' })).setTimeout(30).build().toXdr();

function deskWith(who: string) {
  const desk = new Desk(TESTNET);
  vi.spyOn(desk, 'case').mockResolvedValue(record);
  vi.spyOn(desk, 'controllerOf').mockResolvedValue(company.address);
  vi.spyOn(desk.chain, 'ledger').mockResolvedValue(1_000);
  vi.spyOn(desk.chain, 'entriesForAnyone').mockResolvedValue([entryFor(desk, who)]);
  return desk;
}
afterEach(() => vi.restoreAllMocks());

describe('signing an offer', () => {
  test('the signature lasts 7 days and is tied to the holder', async () => {
    const offer = await signOffer(deskWith(holder.address), holder, ID, 'One order.', terms);
    expect(offer.expiresAtLedger).toBe(1_000 + 120_960);
    const info = inspectAuthEntry(xdr.SorobanAuthorizationEntry.fromXdr(offer.signed, 'base64'));
    expect([info.address, info.signed]).toEqual([holder.address, true]);
  });
  test('someone who is not the holder cannot make one', async () => {
    await expect(signOffer(deskWith(holder.address), stranger, ID, 'x', terms)).rejects.toThrow(/not the holder/);
  });
});

describe('accepting an offer', () => {
  const offerFrom = (signer: Signer) => signOffer(deskWith(signer.address), signer, ID, 'One order.', terms);

  test("hands the network the holder's own signature and the exact terms", async () => {
    const offer = await offerFrom(holder);
    const desk = deskWith(holder.address);
    const invoke = vi.spyOn(desk.chain, 'invoke').mockResolvedValue({ hash: 'h', value: 'vault' });
    await acceptOffer(desk, company, offer);
    const [payer, , signers, ready] = invoke.mock.calls[0]!;
    expect([payer.address, signers?.map((s) => s.address)]).toEqual([company.address, [company.address]]);
    expect(ready?.map((e) => e.toXdr('base64'))).toEqual([offer.signed]);
  });
  test('a link signed by anyone but the holder is refused before asking the network', async () => {
    const offer = await offerFrom(stranger);
    const desk = deskWith(holder.address);
    const prepare = vi.spyOn(desk.chain, 'prepare');
    await expect(prepareAcceptance(desk, company.address, offer)).rejects.toThrow(/not signed by the frozen account holder/);
    await expect(prepareAcceptance(desk, company.address, { ...offer, signed: 'AAAA' })).rejects.toThrow(/damaged/);
    expect(prepare).not.toHaveBeenCalled();
  });
});

describe('hostile links', () => {
  const good: Offer = { caseId: ID, statement: 'x', signed: 'AAAA', expiresAtLedger: 5, terms };
  test.each<[string, Offer]>([
    ['a date the browser cannot show', { ...good, terms: { ...terms, until: 9e15 } }],
    ['a negative date', { ...good, terms: { ...terms, latest: -1 } }],
    ['a negative amount', { ...good, terms: { ...terms, amount: -5n } }],
    ['a decider that is not an address', { ...good, terms: { ...terms, decider: 'javascript:alert(1)' } }],
    ['a case number of the wrong shape', { ...good, caseId: '../../x' }],
  ])('%s is refused', (_, offer) => expect(() => decodeOffer(encodeOffer(offer))).toThrow(/damaged/));
});

describe('sending something signed elsewhere', () => {
  test('explains text that is not a transaction', async () => {
    await expect(new Desk(TESTNET).chain.submit('hello')).rejects.toThrow(/not a Stellar transaction/);
  });
  test.each([
    // The first was recorded on testnet, from a company that needs two signatures.
    [{ tx_failed: ['op_bad_auth'] }, /enough signatures/],
    ['tx_bad_seq', /out of date/],
    ['tx_too_late', /out of date/],
    ['tx_insufficient_fee', /tx_insufficient_fee/],
  ])('explains %j', async (result, message) => {
    const { chain } = new Desk(TESTNET);
    vi.spyOn(chain.rpc, 'sendTransaction').mockResolvedValue({ status: 'ERROR', errorResult: { fee_charged: '1', result } } as never);
    await expect(chain.submit(unsent())).rejects.toThrow(message);
  });
  test.each([[[1, 0, 0, 0], false], [[1, 0, 1, 0], false], [[1, 0, 2, 3], true], [[0, 0, 0, 0], true]])('weights %j need more signatures: %s', async (weights, more) => {
    const { chain } = new Desk(TESTNET);
    vi.spyOn(chain.rpc, 'getLedgerEntries').mockResolvedValue({ latestLedger: 1, entries: [{ val: { type: 'account', value: { seqNum: 1n, thresholds: { value: new Uint8Array(weights) } } } }] } as never);
    expect(await chain.needsMoreSignatures(company.address)).toBe(more);
  });
});

describe('people in a case', () => {
  const deal = { terms } as Deal;
  test('one address can play several parts', () => {
    expect(rolesOf(holder.address, [], record, null)).toEqual(['holder']);
    expect(rolesOf(claimant.address, [TOKEN], record, deal)).toEqual(['company', 'claimant']);
    expect(rolesOf(stranger.address, [], record, deal)).toEqual([]);
  });
  test('a case found twice is listed once, newest first', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { records: [{ asset_code: 'TESTUSD' }] } }) }));
    const desk = new Desk(TESTNET);
    const other = 'cd'.repeat(32);
    vi.spyOn(desk, 'casesOf').mockImplementation(async (who) => (who === company.address ? [ID] : [other, ID]));
    vi.spyOn(desk, 'case').mockImplementation(async (id) => ({ ...record, id, openedAt: id === ID ? 1 : 2 }));
    vi.spyOn(desk, 'deal').mockResolvedValue(null);
    vi.spyOn(desk, 'unanswered').mockResolvedValue(false);
    vi.spyOn(desk, 'tokenCode').mockResolvedValue('TESTUSD');
    const { cases, more } = await casesFor(desk, company.address);
    expect(cases.map((c) => c.record.id)).toEqual([other, ID]);
    expect(more).toBe(false);
    vi.unstubAllGlobals();
  });
  test('knows who can be paid', async () => {
    const line = (authorized: boolean) => ({ asset_code: 'USDC', asset_issuer: company.address, is_authorized: authorized });
    const account = (balances: unknown[], status = 200) => vi.stubGlobal('fetch', async () => ({ ok: status === 200, status, json: async () => ({ balances }) }));
    const ask = () => canReceive(TESTNET, claimant.address, 'USDC', company.address);
    account([line(true)]); expect(await ask()).toBe(true);
    account([line(false)]); expect(await ask()).toBe(false);
    account([]); expect(await ask()).toBe(false);
    account([], 404); expect(await ask()).toBe(false);
    account([], 500); await expect(ask()).rejects.toThrow(/error/);
    vi.unstubAllGlobals();
  });
  test('refuses an exchange customer address, which would lose track of the money', () => {
    expect(() => readPayee('MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUQ')).toThrow(/shared account/);
  });
});
