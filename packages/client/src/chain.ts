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
/** How long a transaction stays valid when one person signs and sends it at once. */
const SEND_WITHIN = 120;
/** Simulated reads need a source account but never touch it. */
const NOBODY = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

/** How long to keep asking a network that is silent or behind: about 8 seconds. */
const TRIES = 6;
const PAUSE_MS = 1_500;

const accountKey = (address: string) => xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrPublicKey() }));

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
    return new Account(address, (await this.entry(address)).seqNum.toString());
  }

  /**
   * Creates a test account. The free service behind this drops requests, and
   * sometimes creates the account but loses the reply.
   */
  async fund(address: string): Promise<void> {
    await this.steady(async () => {
      try {
        await this.rpc.fundAddress(address);
      } catch (error) {
        const { entries } = await this.rpc.getLedgerEntries(accountKey(address));
        if (entries.length === 0) throw error;
      }
    });
  }

  private async entry(address: string) {
    const key = accountKey(address);
    const { entries } = await this.steady(() => this.rpc.getLedgerEntries(key), (a) => a.entries.length > 0 && a.latestLedger >= this.seen);
    const found = entries[0]?.val;
    if (found?.type !== 'account') throw new DeskError(`This account does not exist on the ${this.label} yet. It needs some XLM first.`);
    return found.value;
  }

  /** True if this account needs more than its own key to send a transaction. */
  async needsMoreSignatures(address: string): Promise<boolean> {
    const { thresholds: { value } } = await this.entry(address);
    const [ownWeight = 0, , needed = 0] = value;
    return ownWeight < Math.max(1, needed);
  }

  private build(source: Account, op: Op, seconds = SEND_WITHIN): Transaction {
    return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.network.passphrase })
      .addOperation(op).setTimeout(seconds).build();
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

  /** Collects signatures, has the paying account sign, and sends. */
  async invoke<T>(payer: Signer, op: Op, signers: readonly Signer[] = [], ready: readonly Entry[] = []): Promise<Receipt<T>> {
    return this.send<T>(await payer.signTransaction(await this.prepare(payer.address, op, signers, ready)));
  }

  /**
   * Everything but the paying account's own signature. `ready` holds entries
   * signed earlier by someone else. The result is simulated with those
   * signatures in place, so a missing or wrong one is refused here, before
   * anyone else signs and without costing a fee.
   */
  async prepare(payer: string, op: Op, signers: readonly Signer[] = [], ready: readonly Entry[] = [], seconds = SEND_WITHIN): Promise<Transaction> {
    const tx = await this.signedDraft(payer, op, signers, ready, seconds);
    return rpc.assembleTransaction(tx, await this.simulate(tx)).build();
  }

  /**
   * Sends a call that simulation already refuses, so the network itself refuses
   * it and the refusal gets a public record. It borrows the fee and storage
   * list of `like`, a call to the same function that would go through.
   */
  async sendRefused(payer: Signer, op: Op, ready: readonly Entry[], like: Transaction): Promise<never> {
    const draft = await this.signedDraft(payer.address, op, [], ready, SEND_WITHIN);
    const resources = like.toEnvelope().value.tx.ext;
    if (!('value' in resources)) throw new DeskError('The honest call has no resources to copy.');
    const tx = TransactionBuilder.cloneFrom(draft, { fee: like.fee, sorobanData: resources.value as xdr.SorobanTransactionData }).build();
    await this.send(await payer.signTransaction(tx));
    throw new Error('The network accepted a call it should have refused.');
  }

  private async signedDraft(payer: string, op: Op, signers: readonly Signer[], ready: readonly Entry[], seconds: number): Promise<Transaction> {
    const needed = await this.entriesFor(payer, op);
    const validUntil = (await this.ledger()) + SIGNATURE_LEDGERS;
    const auth = await Promise.all(needed.map((entry) => {
      const who = inspectAuthEntry(entry).address;
      const signed = ready.find((r) => inspectAuthEntry(r).address === who);
      if (signed) return signed;
      const signer = signers.find((s) => s.address === who);
      return signer ? signer.signEntry(entry, validUntil) : entry;
    }));

    const draft = this.build(await this.account(payer), op).operations[0]!;
    if (draft.type !== 'invokeHostFunction') throw new DeskError('Only contract calls can be sent this way.');
    return this.build(await this.account(payer), Operation.invokeHostFunction({ func: draft.func, auth }), seconds);
  }

  /** Sends a transaction that was signed somewhere else. */
  async submit<T>(signed: string): Promise<Receipt<T>> {
    let tx: ReturnType<typeof TransactionBuilder.fromXdr>;
    try {
      tx = TransactionBuilder.fromXdr(signed.trim(), this.network.passphrase);
    } catch (cause) {
      throw new DeskError('That is not a Stellar transaction. Paste the whole signed text.', null, { cause });
    }
    if (!('source' in tx)) throw new DeskError('Paste the transaction itself, not one wrapped by a fee payer.');
    return this.send<T>(tx);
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
    if (sent.status === 'ERROR') throw rejected(JSON.stringify(sent.errorResult));
    const result = await this.steady(() => this.rpc.pollTransaction(sent.hash, { attempts: 60 }));
    if (result.status === 'NOT_FOUND') throw new DeskError(`No answer from the network yet. Check transaction ${sent.hash}.`);
    this.seen = Math.max(this.seen, result.ledger);
    if (result.status === 'FAILED') throw new RefusedOnChain(sent.hash, JSON.stringify(result.resultXdr));
    return { hash: sent.hash, value: (result.returnValue ? scValToNative(result.returnValue) : undefined) as T };
  }
}

/** The network would not even try the transaction. */
function rejected(detail: string): DeskError {
  if (/(tx|op)_bad_auth/.test(detail)) return new DeskError('The network rejected this: it does not carry enough signatures from the paying account.');
  if (/tx_(bad_seq|too_late)/.test(detail)) return new DeskError('This transaction is out of date. Prepare a new one and sign that.');
  return new DeskError(`The network rejected this: ${detail}`);
}

function whyRefused(detail: string): string {
  if (detail.includes('src_not_authorized')) return 'The network refused the payment: this account is frozen.';
  if (/trapped/i.test(detail)) return 'The network ran this and refused it, so nothing changed. Something may have moved just before. Try again.';
  return `The network refused this: ${detail}`;
}

/** The network ran the transaction and refused it. The hash is public proof. */
export class RefusedOnChain extends DeskError {
  readonly hash: string;

  constructor(hash: string, detail: string) {
    super(whyRefused(detail));
    this.name = 'RefusedOnChain';
    this.hash = hash;
  }
}
