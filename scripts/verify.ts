// Checks the saved run and our claims against Stellar:
//   1. the deployed desk and switch run the code recorded here,
//   2. every transaction exists, ended as recorded, and called what we say it
//      called, on the contract we say it called,
//   3. each case, read from the desk, has the amount and ending recorded,
//   4. every claim names real steps and tests. It does not run the tests:
//      `npm run contracts:test` does.
//
//   npm run verify
import { readFile } from 'node:fs/promises';
import { scValToNative, xdr } from '@stellar/stellar-sdk';
import { Desk, TESTNET, formatAmount } from '@thawdesk/client';

interface Step { step: string; result: 'done' | 'refused' | 'checked'; tx?: string; call?: string }
interface Claim { claim: string; steps: string[]; tests: string[] }
interface Evidence {
  passed: boolean; desk: string; deskCode: string; token: string; switches: string[];
  cases: { id: string; inDispute: string; outcome: string }[]; steps: Step[];
}
interface Operation { type: string; function?: string; parameters?: { value: string }[] }

const readJson = async <T>(path: string) => JSON.parse(await readFile(path, 'utf8')) as T;
const evidence = await readJson<Evidence>('evidence/testnet.json');
const desk = new Desk(TESTNET);
const NAMES = new Map([[evidence.desk, 'desk'], [evidence.token, 'token'], ...evidence.switches.map((s) => [s, 'switch'] as const)]);
let failures = 0;

function check(what: string, passed: boolean) {
  if (!passed) failures += 1;
  console.log(`${passed ? 'ok    ' : 'FAILED'} ${what}`);
}

async function horizon<T>(path: string): Promise<T | null> {
  const response = await fetch(`${TESTNET.horizon}/transactions/${path}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Stellar answered ${response.status}. Try again in a minute.`);
  return (await response.json()) as T;
}

/** What a transaction did, in the network's own words: "desk.settle", "payment". */
async function callIn(tx: string): Promise<string | undefined> {
  const operation = (await horizon<{ _embedded: { records: Operation[] } }>(`${tx}/operations`))?._embedded.records[0];
  if (operation?.type !== 'invoke_host_function') return operation?.type;
  if (!operation.function?.endsWith('InvokeContract')) return 'create';
  const [contract, name] = operation.parameters!.map((p) => scValToNative(xdr.ScVal.fromXdr(p.value, 'base64')) as string);
  return `${NAMES.get(contract!) ?? 'unknown'}.${name}`;
}

check('the proof run finished', evidence.passed);
check('it used the desk this package uses', evidence.desk === TESTNET.desk);
check(`desk code is ${evidence.deskCode.slice(0, 12)}…`, (await desk.chain.codeOf(evidence.desk)) === evidence.deskCode);
for (const address of evidence.switches) {
  check(`switch ${address.slice(0, 6)}… runs the known switch code`, (await desk.chain.codeOf(address)) === TESTNET.switchCode);
}

for (const { step, result, tx, call } of evidence.steps) {
  if (!tx) continue;
  const found = await horizon<{ successful: boolean }>(tx);
  const did = await callIn(tx);
  check(`${step} (${result}, ${did})`, found?.successful === (result === 'done') && (call ?? 'payment') === did);
}

for (const { id, inDispute, outcome } of evidence.cases) {
  const [record, deal] = await Promise.all([desk.case(id), desk.deal(id)]);
  const held = formatAmount(deal?.terms.amount ?? 0n);
  check(`case ${id.slice(0, 8)}… held ${held} and is ${outcome}`, `${record.status}, ${record.outcome}` === outcome && held === inDispute);
}

const unsent = evidence.steps.filter(({ result, tx }) => result === 'refused' && !tx).length;
console.log(`note   ${unsent} refusals were stopped before they reached the ledger, so there is no trace to check. Run \`npm run prove\` to see them again.`);

const claims = await readJson<Claim[]>('evidence/claims.json');
const tests = (await Promise.all(['desk', 'switch'].map((name) => readFile(`contracts/${name}/src/test.rs`, 'utf8')))).join('\n');
for (const { claim, steps, tests: named } of claims) {
  const backed = steps.every((s) => evidence.steps.some(({ step }) => step === s)) && named.every((t) => tests.includes(`fn ${t}()`));
  const shown = [steps.length > 0 && 'on the test network', named.length > 0 && 'in contract tests'].filter(Boolean).join(' and ');
  check(`claim: ${claim} (shown ${shown})`, backed && steps.length + named.length > 0);
}

console.log(failures === 0 ? '\nEverything checked.' : `\n${failures} checks failed.`);
process.exitCode = failures === 0 ? 0 : 1;
