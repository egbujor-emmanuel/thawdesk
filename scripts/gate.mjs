// Testnet proof run. Creates throwaway accounts, deploys a USDC-style token and
// the desk, then runs freezes, two-signature deals, a ruling and releases,
// including the attempts that must fail. Every result is written to evidence/testnet.json.
//
//   node scripts/gate.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import {
  Address, Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder,
  AuthRevocableFlag, authorizeEntry, hash, inspectAuthEntry, nativeToScVal, rpc, scValToNative,
} from '@stellar/stellar-sdk';

const NETWORK = Networks.TESTNET;
const server = new rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new Horizon.Server('https://horizon-testnet.stellar.org');
const EXPLORER = 'https://stellar.expert/explorer/testnet';
const DOLLAR = 10_000_000n;
const WASM = 'target/wasm32v1-none/release';

const evidence = { ranAt: new Date().toISOString(), network: 'testnet', accounts: {}, contracts: {}, steps: [] };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function record(step, detail) {
  evidence.steps.push({ step, ...detail });
  console.log(`${detail.refused ? 'refused' : 'ok     '}  ${step}  ${detail.tx ?? detail.error ?? ''}`);
}

async function submit(tx) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error(`rejected: ${JSON.stringify(sent.errorResult)}`);
  const result = await server.pollTransaction(sent.hash, { attempts: 60 });
  if (result.status !== 'SUCCESS') {
    throw Object.assign(new Error(`failed on-chain: ${JSON.stringify(result.resultXdr)}`), { tx: sent.hash });
  }
  return { hash: sent.hash, value: result.returnValue && scValToNative(result.returnValue) };
}

async function classic(source, operations, signers) {
  const builder = new TransactionBuilder(await server.getAccount(source.publicKey()), { fee: '1000', networkPassphrase: NETWORK });
  operations.forEach((op) => builder.addOperation(op));
  const tx = builder.setTimeout(120).build();
  signers.forEach((s) => tx.sign(s));
  return submit(tx);
}

/** Simulates, collects one signature from each party, then simulates again with
 *  the signatures so the network checks them before anything is sent. */
async function invoke(source, operation, signers = []) {
  const build = async (op) =>
    new TransactionBuilder(await server.getAccount(source.publicKey()), { fee: BASE_FEE, networkPassphrase: NETWORK })
      .addOperation(op).setTimeout(120).build();
  const draft = await build(operation);
  const sim = await server.simulateTransaction(draft);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error.split('\n')[0]);

  const { sequence } = await server.getLatestLedger();
  const auth = await Promise.all((sim.result?.auth ?? []).map((entry) => signEntry(entry, signers, sequence + 100)));
  const { func } = draft.operations[0];
  const signed = await build(Operation.invokeHostFunction({ func, auth }));
  const checked = await server.simulateTransaction(signed);
  if (rpc.Api.isSimulationError(checked)) throw new Error(checked.error.split('\n')[0]);
  const ready = rpc.assembleTransaction(signed, checked).build();
  ready.sign(source);
  return submit(ready);
}

/** Signs an entry with the key it names. Entries nobody here can sign are left
 *  unsigned, and the network then refuses them. */
function signEntry(entry, signers, validUntil) {
  const { address } = inspectAuthEntry(entry);
  const signer = signers.find((s) => s.publicKey() === address);
  return signer ? authorizeEntry(entry, signer, validUntil, NETWORK) : entry;
}

const call = (contract, fn, ...args) => Operation.invokeContractFunction({ contract, function: fn, args });
const addr = (a) => new Address(a).toScVal();
const bytes = (b) => nativeToScVal(b, { type: 'bytes' });
const i128 = (n) => nativeToScVal(n, { type: 'i128' });
const u64 = (n) => nativeToScVal(BigInt(n), { type: 'u64' });
const sha = (text) => hash(Buffer.from(text));

function termsVal({ amount, until, latest, claimant, decider }) {
  return nativeToScVal(
    { amount: i128(amount), claimant: addr(claimant), decider: addr(decider), latest: u64(latest), until: u64(until) },
    { type: { amount: ['symbol'], claimant: ['symbol'], decider: ['symbol'], latest: ['symbol'], until: ['symbol'] } },
  );
}

/** A refusal only counts if it happens for the expected reason. */
async function mustFail(step, reason, attempt) {
  let error;
  try {
    await attempt();
  } catch (caught) {
    error = caught;
  }
  if (!error) throw new Error(`${step}: this should have been refused`);
  if (!reason.test(error.message)) throw new Error(`${step}: refused for the wrong reason`, { cause: error });
  record(step, { refused: true, error: error.message.slice(0, 200), tx: error.tx });
}

async function upload(source, file) {
  const wasm = await readFile(`${WASM}/${file}`);
  const { hash: tx } = await invoke(source, Operation.uploadContractWasm({ wasm }));
  record(`upload ${file} (${wasm.length} bytes)`, { tx });
  return hash(wasm);
}

const people = Object.fromEntries(['company', 'shop', 'cafe', 'supplier', 'claimant', 'decider', 'stranger'].map((n) => [n, Keypair.random()]));
const { company, shop, cafe, supplier, claimant, decider, stranger } = people;
for (const [name, key] of Object.entries(people)) evidence.accounts[name] = key.publicKey();

try {
  await Promise.all(Object.values(people).map((k) => server.requestAirdrop(k.publicKey())));
  record('seven throwaway accounts funded by Friendbot', {});

  const dollars = new Asset('TUSD', company.publicKey());
  const trust = (k) => Operation.changeTrust({ asset: dollars, source: k.publicKey() });
  const setup = await classic(company, [
    Operation.setOptions({ setFlags: AuthRevocableFlag }),
    ...[shop, cafe, supplier, claimant].map(trust),
    Operation.payment({ asset: dollars, amount: '80000', destination: shop.publicKey() }),
    Operation.payment({ asset: dollars, amount: '500', destination: cafe.publicKey() }),
  ], [company, shop, cafe, supplier, claimant]);
  record('token set up like USDC (freezing on, clawback off): shop holds 80,000, cafe 500', { tx: setup.hash });

  const asset = await invoke(company, Operation.createStellarAssetContract({ asset: dollars }));
  const token = dollars.contractId(NETWORK);
  record('token contract created', { tx: asset.hash });

  const vaultHash = await upload(company, 'thawdesk_vault.wasm');
  const deskHash = await upload(company, 'thawdesk_desk.wasm');
  const deployed = await invoke(company, Operation.createCustomContract({
    address: new Address(company.publicKey()), wasmHash: deskHash, constructorArgs: [bytes(vaultHash)], salt: randomBytes(32),
  }));
  const desk = deployed.value;
  evidence.contracts = { desk, token, deskWasm: Buffer.from(deskHash).toString('hex'), vaultWasm: Buffer.from(vaultHash).toString('hex') };
  record('desk deployed', { tx: deployed.hash });

  const pay = (n) => classic(shop, [Operation.payment({ asset: dollars, amount: n, destination: supplier.publicKey() })], [shop]);
  const setFrozen = (address, frozen) => invoke(company, call(token, 'set_authorized', addr(address), nativeToScVal(!frozen)), [company]);
  const open = (who, statement) => invoke(who, call(desk, 'open', addr(token), addr(who.publicKey()), bytes(randomBytes(32)), bytes(sha(statement))), [who]);
  const settle = (id, terms, signers) => invoke(stranger, call(desk, 'settle', bytes(id), termsVal(terms)), signers);
  const release = (id) => invoke(stranger, call(desk, 'release', bytes(id)));
  const deal = (dollarsHeld, seconds) => {
    const now = Math.floor(Date.now() / 1000);
    return { amount: dollarsHeld * DOLLAR, until: now + seconds, latest: now + 86_400, claimant: claimant.publicKey(), decider: decider.publicKey() };
  };
  const holds = async (who, want) => {
    const { balances } = await horizon.loadAccount(who.publicKey());
    const { balance } = balances.find((b) => b.asset_code === 'TUSD');
    if (Number(balance) !== want) throw new Error(`expected a balance of ${want}, found ${balance}`);
    record(`balance checked on Horizon: ${want}`, {});
  };

  await mustFail('open a case while not frozen', /Contract, #3\)/, () => open(shop, 'Nothing is wrong.'));
  record('company freezes the shop', { tx: (await setFrozen(shop.publicKey(), true)).hash });
  await mustFail('shop tries to pay a supplier 1,000', /src_not_authorized/, () => pay('1000'));

  const opened = await open(shop, 'Only order 1182, for $50, is in dispute.');
  const shopCase = Buffer.from(opened.value);
  record('shop opens a case', { tx: opened.hash, case: shopCase.toString('hex') });
  const shopDeal = deal(50n, 150);
  await mustFail('settle with only the shop signing', /Auth/, () => settle(shopCase, shopDeal, [shop]));
  await mustFail('settle with only the company signing', /Auth/, () => settle(shopCase, shopDeal, [company]));
  const settled = await settle(shopCase, shopDeal, [shop, company]);
  record('both sign, a stranger submits: 50 held, the rest freed', { tx: settled.hash, vault: settled.value });
  record('shop pays the supplier 1,000', { tx: (await pay('1000')).hash });

  record('company freezes the cafe', { tx: (await setFrozen(cafe.publicKey(), true)).hash });
  const cafeOpened = await open(cafe, 'One refund of $10 is in dispute.');
  const cafeCase = Buffer.from(cafeOpened.value);
  record('cafe opens a case', { tx: cafeOpened.hash, case: cafeCase.toString('hex') });
  const cafeSettled = await settle(cafeCase, deal(10n, 3_600), [cafe, company]);
  record('cafe settles: 10 held in a different vault', { tx: cafeSettled.hash, vault: cafeSettled.value });
  if (cafeSettled.value === settled.value) throw new Error('both cases share a vault');

  await mustFail('release before the limit', /Contract, #10\)/, () => release(shopCase));
  record("company freezes the shop's vault", { tx: (await setFrozen(settled.value, true)).hash });
  await sleep(Math.max(0, (shopDeal.until + 8) * 1000 - Date.now()));
  await mustFail("release from the frozen vault", /Contract, #11\)/, () => release(shopCase));
  const ruled = await invoke(decider, call(desk, 'rule', bytes(cafeCase), i128(4n * DOLLAR), bytes(sha('Refund was partly owed.'))), [decider]);
  record("the cafe's vault still works: decider awards 4, returns 6", { tx: ruled.hash });
  await holds(cafe, 496);
  await holds(claimant, 4);

  record("company unfreezes the shop's vault", { tx: (await setFrozen(settled.value, false)).hash });
  record('a stranger sends the 50 back to the shop', { tx: (await release(shopCase)).hash });
  await mustFail('release a second time', /Contract, #6\)/, () => release(shopCase));
  await holds(shop, 79_000);
  evidence.passed = true;
} catch (error) {
  evidence.passed = false;
  evidence.error = String(error.stack ?? error);
  console.error(error);
  process.exitCode = 1;
} finally {
  evidence.explorer = EXPLORER;
  await mkdir('evidence', { recursive: true });
  await writeFile('evidence/testnet.json', `${JSON.stringify(evidence, null, 2)}\n`);
}
