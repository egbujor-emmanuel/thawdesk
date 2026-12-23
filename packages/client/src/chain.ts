import {
  Account, BASE_FEE, Operation, TransactionBuilder, inspectAuthEntry, rpc, scValToNative, type Transaction, type xdr,
  StrKey,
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

/** The first error event comes from the contract that failed; later ones only pass it on. */
export function whoRaised(events: readonly xdr.DiagnosticEvent[], desk: string | null | undefined): RaisedBy {
  const first = events.map((e) => e.event).find((e) => scValToNative(e.body.v0.topics[0]!) === 'error');
  const contract = first?.contractId ? StrKey.encodeContract(first.contractId.value) : null;
  return contract === null || contract === desk ? 'desk' : 'token';
}

export class Chain {
  readonly rpc: rpc.Server;

  readonly network: Network;

  constructor(network: Network) {
    this.network = network;
    if (!network.rpc) throw new DeskError(`Contracts are not available on ${network.name}.`);
    this.rpc = new rpc.Server(network.rpc);
  }

  private build(source: Account, op: Op, fee = BASE_FEE): Transaction {
    return new TransactionBuilder(source, { fee, networkPassphrase: this.network.passphrase })
      .addOperation(op).setTimeout(120).build();
  }

  private async simulate(tx: Transaction) {
    const result = await this.rpc.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(result)) throw explain(result.error, whoRaised(result.events, this.network.desk));
    return result;
  }

  async read<T>(op: Op): Promise<T> {
    const result = await this.simulate(this.build(new Account(NOBODY, '0'), op));
    return scValToNative(result.result!.retval) as T;
  }

  /** The signatures an operation needs, unsigned. */
  async entriesFor(source: string, op: Op): Promise<readonly Entry[]> {
    const result = await this.simulate(this.build(await this.rpc.getAccount(source), op));
    return result.result?.auth ?? [];
  }

  async ledger(): Promise<number> {
    return (await this.rpc.getLatestLedger()).sequence;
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

    const source = await this.rpc.getAccount(payer.address);
    const draft = this.build(source, op).operations[0]!;
    if (draft.type !== 'invokeHostFunction') throw new DeskError('Only contract calls can be sent this way.');
    const tx = this.build(await this.rpc.getAccount(payer.address), Operation.invokeHostFunction({ func: draft.func, auth }));
    const checked = await this.simulate(tx);
    return this.send<T>(await payer.signTransaction(rpc.assembleTransaction(tx, checked).build()));
  }

  /** Ordinary payments and account settings, signed by everyone involved. */
  async classic(payer: Signer, operations: readonly Op[], signers: readonly Signer[]): Promise<Receipt> {
    const builder = new TransactionBuilder(await this.rpc.getAccount(payer.address), { fee: '1000', networkPassphrase: this.network.passphrase });
    operations.forEach((op) => builder.addOperation(op));
    let tx = builder.setTimeout(120).build();
    for (const signer of signers) tx = await signer.signTransaction(tx);
    return this.send(tx);
  }

  private async send<T>(tx: Transaction): Promise<Receipt<T>> {
    const sent = await this.rpc.sendTransaction(tx);
    if (sent.status === 'ERROR') throw new DeskError(`The network rejected this: ${JSON.stringify(sent.errorResult)}`);
    const result = await this.rpc.pollTransaction(sent.hash, { attempts: 60 });
    if (result.status === 'NOT_FOUND') throw new DeskError(`No answer from the network yet. Check transaction ${sent.hash}.`);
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
