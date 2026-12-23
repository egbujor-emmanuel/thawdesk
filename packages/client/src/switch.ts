import { Address, Operation, type xdr } from '@stellar/stellar-sdk';
import type { Chain, Receipt } from './chain.ts';
import { address, bytes, fingerprint, fromHex, seconds, termsVal, units, type Desk, type Terms } from './desk.ts';
import { DeskError } from './errors.ts';
import type { Signer } from './signer.ts';

export interface SwitchRules {
  readonly token: string;
  readonly company: string;
  /** The longest a single freeze may last, in seconds. */
  readonly longest: number;
}

export interface TimedFreeze {
  readonly from: number;
  readonly until: number;
  readonly active: boolean;
  readonly times: number;
}

/**
 * The optional contract that takes over a company's freeze button. Every
 * freeze gets an end date and a reason, and anyone can lift one that is over.
 */
export class FreezeSwitch {
  readonly chain: Chain;
  readonly contract: string;

  constructor(chain: Chain, contract: string) {
    this.chain = chain;
    this.contract = contract;
    chain.recogniseSwitch(contract);
  }

  /** Creates a switch for a token. It takes effect only after `adopt`. */
  static async create(chain: Chain, company: Signer, token: string, longest: number): Promise<{ made: FreezeSwitch; receipt: Receipt }> {
    const code = chain.network.switchCode;
    if (!code) throw new DeskError(`The freeze switch is not available on ${chain.network.name}.`);
    const op = Operation.createCustomContract({
      address: new Address(company.address),
      wasmHash: fromHex(code),
      salt: crypto.getRandomValues(new Uint8Array(32)),
      constructorArgs: [address(token), address(company.address), seconds(longest)],
    });
    const receipt = await chain.invoke<string>(company, op, [company]);
    return { made: new FreezeSwitch(chain, receipt.value), receipt };
  }

  /** The switch in charge of this token, or null if someone else holds the button. */
  static async controlling(desk: Desk, token: string): Promise<FreezeSwitch | null> {
    const controller = await desk.controllerOf(token);
    if (!controller.startsWith('C')) return null;
    const known = (await desk.chain.codeOf(controller)) === desk.chain.network.switchCode;
    return known ? new FreezeSwitch(desk.chain, controller) : null;
  }

  private call(name: string, ...args: xdr.ScVal[]) {
    return Operation.invokeContractFunction({ contract: this.contract, function: name, args });
  }

  /**
   * Hands the token's controls to this switch for good. The company keeps
   * freezing and issuing, through the switch. It loses taking money back.
   */
  async adopt(company: Signer, token: string) {
    if ((await this.rules()).token !== token) throw new DeskError('This switch was made for a different token.');
    const op = Operation.invokeContractFunction({ contract: token, function: 'set_admin', args: [address(this.contract)] });
    return this.chain.invoke(company, op, [company]);
  }

  freeze(company: Signer, holder: string, until: number, reason: string) {
    return this.chain.invoke(company, this.call('freeze', address(holder), seconds(until), bytes(fingerprint(reason))), [company]);
  }

  mint(company: Signer, to: string, amount: bigint) {
    return this.chain.invoke(company, this.call('mint', address(to), units(amount)), [company]);
  }

  lift(company: Signer, holder: string) {
    return this.chain.invoke(company, this.call('lift', address(holder)), [company]);
  }

  /** Ends a freeze whose date has passed. Anyone can pay for this one. */
  expire(payer: Signer, holder: string) {
    return this.chain.invoke(payer, this.call('expire', address(holder)));
  }

  /**
   * Moves the company's role to another account. Both must sign. Needed before
   * locking the issuing account. The new account sends it, so its own history
   * shows from the start that it runs this switch.
   */
  changeCompany(company: Signer, next: Signer) {
    return this.chain.invoke(next, this.call('change_company', address(next.address)), [company, next]);
  }

  acceptOperation(desk: string, id: string, holder: string, terms: Terms) {
    return this.call('accept', address(desk), bytes(fromHex(id)), address(holder), termsVal(terms));
  }

  answer(company: Signer, desk: string, id: string, reason: string) {
    return this.chain.invoke(company, this.call('answer', address(desk), bytes(fromHex(id)), bytes(fingerprint(reason))), [company]);
  }

  dropClaim(company: Signer, desk: string, id: string) {
    return this.chain.invoke(company, this.call('drop_claim', address(desk), bytes(fromHex(id))), [company]);
  }

  async rules(): Promise<SwitchRules> {
    const raw = await this.chain.read<{ token: string; company: string; longest: bigint }>(this.call('rules'));
    return { ...raw, longest: Number(raw.longest) };
  }

  async freezeOf(holder: string): Promise<TimedFreeze | null> {
    const raw = await this.chain.read<{ from: bigint; until: bigint; active: boolean; times: number } | null>(this.call('freeze_of', address(holder)));
    return raw && { from: Number(raw.from), until: Number(raw.until), active: raw.active, times: raw.times };
  }
}

export interface Company {
  /** The account that signs for the token company, or a contract we do not know. */
  readonly address: string;
  /** Set if the company gave its freeze button to a timed switch. */
  readonly freezeSwitch: FreezeSwitch | null;
}

/** Who can freeze this token, looking behind a switch if there is one. */
export async function companyOf(desk: Desk, token: string): Promise<Company> {
  const freezeSwitch = await FreezeSwitch.controlling(desk, token);
  const address = freezeSwitch ? (await freezeSwitch.rules()).company : await desk.controllerOf(token);
  return { address, freezeSwitch };
}
