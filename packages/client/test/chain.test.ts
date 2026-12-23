import { Keypair, Operation } from '@stellar/stellar-sdk';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Chain } from '../src/chain.ts';
import { keySigner } from '../src/signer.ts';
import { TESTNET } from '../src/index.ts';

const WHO = Keypair.random();

/** What the test network says about an account at a given moment. */
function account(sequence: string, latestLedger: number) {
  return { latestLedger, entries: [{ val: { type: 'account', value: { seqNum: BigInt(sequence) } } }] } as never;
}
const nobody = { latestLedger: 100, entries: [] } as never;

function chainAnswering(...answers: (() => unknown)[]) {
  const chain = new Chain(TESTNET);
  let turn = 0;
  const ask = vi.spyOn(chain.rpc, 'getLedgerEntries').mockImplementation(async () => answers[Math.min(turn++, answers.length - 1)]!() as never);
  return { chain, ask };
}
const fail = () => { throw new TypeError('fetch failed'); };
const settle = async <T>(work: Promise<T>) => {
  const outcome = work.then((value) => ({ value }), (error: Error) => ({ error }));
  await vi.runAllTimersAsync();
  return outcome as Promise<{ value?: T; error?: Error }>;
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('asks again when the connection drops', async () => {
  const { chain, ask } = chainAnswering(fail, fail, () => account('7', 100));
  expect((await settle(chain.account(WHO.publicKey()))).value?.sequenceNumber()).toBe('7');
  expect(ask).toHaveBeenCalledTimes(3);
});

test('asks again when a server says an account that exists is missing', async () => {
  const { chain } = chainAnswering(() => nobody, () => account('7', 100));
  expect((await settle(chain.account(WHO.publicKey()))).value?.sequenceNumber()).toBe('7');
});

test('does not trust a server that is behind our last transaction', async () => {
  const { chain } = chainAnswering(() => account('6', 98), () => account('7', 99), () => account('8', 101));
  vi.spyOn(chain.rpc, 'sendTransaction').mockResolvedValue({ status: 'PENDING', hash: 'h' } as never);
  vi.spyOn(chain.rpc, 'pollTransaction').mockResolvedValue({ status: 'SUCCESS', ledger: 100 } as never);
  await settle(chain.classic(keySigner(WHO, TESTNET.passphrase), [Operation.bumpSequence({ bumpTo: '0' })], []));
  expect((await settle(chain.account(WHO.publicKey()))).value?.sequenceNumber()).toBe('8');
});

test('tells a missing account apart from a network that does not answer', async () => {
  const missing = await settle(chainAnswering(() => nobody).chain.account(WHO.publicKey()));
  expect(missing.error?.message).toMatch(/does not exist on the test network/);
  const silent = await settle(chainAnswering(fail).chain.account(WHO.publicKey()));
  expect(silent.error?.message).toMatch(/did not answer/);
  expect((silent.error?.cause as Error).message).toBe('fetch failed');
});

test('keeps trying to create a test account, and notices one made without a reply', async () => {
  const dropped = chainAnswering(() => nobody);
  const fund = vi.spyOn(dropped.chain.rpc, 'fundAddress').mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValue({} as never);
  expect((await settle(dropped.chain.fund(WHO.publicKey()))).error).toBeUndefined();
  expect(fund).toHaveBeenCalledTimes(2);

  const lostReply = chainAnswering(() => account('1', 100));
  const once = vi.spyOn(lostReply.chain.rpc, 'fundAddress').mockRejectedValue(new Error('no reply'));
  expect((await settle(lostReply.chain.fund(WHO.publicKey()))).error).toBeUndefined();
  expect(once).toHaveBeenCalledTimes(1);
});
