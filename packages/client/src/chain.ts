import {
  Account, BASE_FEE, Keypair, Operation, StrKey, TransactionBuilder, inspectAuthEntry, rpc, scValToNative, xdr, type Transaction,
} from '@stellar/stellar-sdk';
import type { Network } from './config.ts';
import { DeskError, explain, type RaisedBy } from './errors.ts';
import type { Signer } from './signer.ts';

type Entry = xdr.SorobanAuthorizationEntry;
type Op = Parameters<TransactionBuilder['addOperation']>[0];

export interface Receipt<T = unknown> {
  readonly hash: string;
  readonly value: T;
}

/** About eight minutes: long enough to sign and send, short enough to expire. */
const SIGNATURE_LEDGERS = 100;
/** Simulated reads need a source account but never touch it. */
const NOBODY = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

/** How long to keep asking a network that is silent or behind: about 8 seconds. */
const TRIES = 6;
const PAUSE_MS = 1_500;

/** The first error event comes from the contract that failed; later ones only pass it on. */
export function whoRaised(events: readonly xdr.DiagnosticEvent[], ours: ReadonlyMap<string, RaisedBy>): RaisedBy {
  const first = events.map((e) => e.event).find((e) => scValToNative(e.body.v0.topics[0]!) === 'error');
  if (!first?.contractId) return 'desk';
  return ours.get(StrKey.encodeContract(first.contractId.value)) ?? 'token';
}

export class Chain {
  readonly rpc: rpc.Server;

  readonly network: Network;
  /** Contracts whose error numbers are ours to explain. */
  private readonly ours = new Map<string, RaisedBy>();

  /** The newest ledger we know of. Answers from before it are out of date. */
  private seen = 0;

  constructor(network: Network) {
    this.network = network;
    if (!network.rpc) throw new DeskError(`Contracts are not available on ${network.name}.`);
    this.rpc = new rpc.Server(network.rpc);
    if (network.desk) this.ours.set(network.desk, 'desk');
  }

  /**
   * Asks until the answer is usable. The public servers sometimes drop a
   * connection, or answer from a copy that has not caught up yet. Everything
   * asked this way is safe to repeat: a signed transaction can only run once.
   */
  private async steady<T>(ask: () => Promise<T>, usable: (answer: T) => boolean = () => true): Promise<T> {
    for (let left = TRIES - 1; ; left -= 1) {
      try {
        const answer = await ask();
        if (usable(answer) || left === 0) return answer;
      } catch (cause) {
        if (left === 0) throw new DeskError(`Stellar's ${this.label} did not answer. Please try again in a minute.`, null, { cause });
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }

  private get label() {
    return this.network.name === 'testnet' ? 'test network' : 'live network';
  }

  /** The account as it is now, ready to pay for its next transaction. */
  async account(address: string): Promise<Account> {
    const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrPublicKey() }));
    const { entries } = await this.steady(() => this.rpc.getLedgerEntries(key), (a) => a.entries.length > 0 && a.latestLedger >= this.seen);
    const found = entries[0]?.val;
    if (found?.type !== 'account') throw new DeskError(`This account does not exist on the ${this.label} yet. It needs some XLM first.`);
    return new Account(address, found.value.seqNum.toString());
  }

  private build(source: Account, op: Op, fee = BASE_FEE): Transaction {
    return new TransactionBuilder(source, { fee, networkPassphrase: this.network.passphrase })
      .addOperation(op).setTimeout(120).build();
  }

  /** `discover` lists the signatures needed, including any below another contract. */
  private async simulate(tx: Transaction, discover = false) {
    const result = await this.steady(() => this.rpc.simulateTransaction(tx, undefined, discover ? 'record_allow_nonroot' : undefined), (a) => a.latestLedger >= this.seen);
    if (rpc.Api.isSimulationError(result)) throw explain(result.error, whoRaised(result.events, this.ours));
    return result;
  }

  async read<T>(op: Op): Promise<T> {
    const result = await this.simulate(this.build(new Account(NOBODY, '0'), op));
    return scValToNative(result.result!.retval) as T;
  }

  /** The signatures an operation needs, unsigned. */
  async entriesFor(source: string, op: Op): Promise<readonly Entry[]> {
    const result = await this.simulate(this.build(await this.account(source), op), true);
    return result.result?.auth ?? [];
  }

  /** The signatures an operation needs when someone not yet known will pay for it. */
  async entriesForAnyone(op: Op): Promise<readonly Entry[]> {
    const result = await this.simulate(this.build(new Account(NOBODY, '0'), op), true);
    return result.result?.auth ?? [];
  }

  recogniseSwitch(contract: string) {
    this.ours.set(contract, 'switch');
  }

  /** The fingerprint of a contract's code, or null for a built-in contract. */
  async codeOf(contract: string): Promise<string | null> {
    const { executable } = await this.steady(() => this.rpc.getContractInstance(contract));
    return executable.type === 'contractExecutableWasm' ? Array.from(executable.wasmHash.value, (n) => n.toString(16).padStart(2, '0')).join('') : null;
  }

  async ledger(): Promise<number> {
    return (await this.steady(() => this.rpc.getLatestLedger(), (a) => a.sequence >= this.seen)).sequence;
  }

  /**
   * Collects signatures and sends. `ready` holds entries signed earlier by
   * someone else. The signed transaction is simulated again before sending, so
   * a missing or wrong signature is refused without costing a fee.
   */
  async invoke<T>(payer: Signer, op: Op, signers: readonly Signer[] = [], ready: readonly Entry[] = []): Promise<Receipt<T>> {
    const needed = await this.entriesFor(payer.address, op);
    const validUntil = (await this.ledger()) + SIGNATURE_LEDGERS;
    const auth = await Promise.all(needed.map((entry) => {
      const who = inspectAuthEntry(entry).address;
      const signed = ready.find((r) => inspectAuthEntry(r).address === who);
      if (signed) return signed;
      const signer = signers.find((s) => s.address === who);
      return signer ? signer.signEntry(entry, validUntil) : entry;
    }));

    const source = await this.account(payer.address);
    const draft = this.build(source, op).operations[0]!;
    if (draft.type !== 'invokeHostFunction') throw new DeskError('Only contract calls can be sent this way.');
    const tx = this.build(await this.account(payer.address), Operation.invokeHostFunction({ func: draft.func, auth }));
    const checked = await this.simulate(tx);
    return this.send<T>(await payer.signTransaction(rpc.assembleTransaction(tx, checked).build()));
  }

  /** Ordinary payments and account settings, signed by everyone involved. */
  async classic(payer: Signer, operations: readonly Op[], signers: readonly Signer[]): Promise<Receipt> {
    const builder = new TransactionBuilder(await this.account(payer.address), { fee: '1000', networkPassphrase: this.network.passphrase });
    operations.forEach((op) => builder.addOperation(op));
    let tx = builder.setTimeout(120).build();
    for (const signer of signers) tx = await signer.signTransaction(tx);
    return this.send(tx);
  }

  private async send<T>(tx: Transaction): Promise<Receipt<T>> {
    const sent = await this.steady(() => this.rpc.sendTransaction(tx), (a) => a.status !== 'TRY_AGAIN_LATER');
    if (sent.status === 'ERROR') throw new DeskError(`The network rejected this: ${JSON.stringify(sent.errorResult)}`);
    const result = await this.steady(() => this.rpc.pollTransaction(sent.hash, { attempts: 60 }));
    if (result.status === 'NOT_FOUND') throw new DeskError(`No answer from the network yet. Check transaction ${sent.hash}.`);
    this.seen = Math.max(this.seen, result.ledger);
    if (result.status === 'FAILED') throw new RefusedOnChain(sent.hash, JSON.stringify(result.resultXdr));
    return { hash: sent.hash, value: (result.returnValue ? scValToNative(result.returnValue) : undefined) as T };
  }
}

/** The network ran the transaction and refused it. The hash is public proof. */
export class RefusedOnChain extends DeskError {
  readonly hash: string;

  constructor(hash: string, detail: string) {
    super(detail.includes('src_not_authorized') ? 'The network refused the payment: this account is frozen.' : `The network refused this: ${detail}`);
    this.name = 'RefusedOnChain';
    this.hash = hash;
  }
}
