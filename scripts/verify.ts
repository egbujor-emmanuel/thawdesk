// Checks our claims against Stellar instead of taking them from us:
//   1. the deployed desk and switch run the code recorded here,
//   2. every transaction in evidence/testnet.json exists and ended as stated,
//   3. each case ended the way the evidence says,
//   4. every claim in evidence/claims.json points to a real step and test.
//
//   npm run verify
import { readFile } from 'node:fs/promises';
import { Desk, TESTNET } from '@thawdesk/client';

interface Step { step: string; result: 'done' | 'refused' | 'checked'; tx?: string }
interface Claim { claim: string; steps: string[]; tests: string[] }
interface Evidence { passed: boolean; desk: string; deskCode: string; switches: string[]; cases: { id: string; outcome: string }[]; steps: Step[] }

const evidence = JSON.parse(await readFile('evidence/testnet.json', 'utf8')) as Evidence;
const desk = new Desk(TESTNET);
let failures = 0;

function check(what: string, passed: boolean) {
  if (!passed) failures += 1;
  console.log(`${passed ? 'ok    ' : 'FAILED'} ${what}`);
}

check('the proof run finished', evidence.passed);
check('it used the desk this package uses', evidence.desk === TESTNET.desk);
check(`desk code is ${evidence.deskCode.slice(0, 12)}…`, (await desk.chain.codeOf(evidence.desk)) === evidence.deskCode);
for (const address of evidence.switches) {
  check(`switch ${address.slice(0, 6)}… runs the known switch code`, (await desk.chain.codeOf(address)) === TESTNET.switchCode);
}

for (const { step, result, tx } of evidence.steps) {
  if (!tx) continue;
  const response = await fetch(`${TESTNET.horizon}/transactions/${tx}`);
  const found = response.ok ? ((await response.json()) as { successful: boolean }) : null;
  check(`${step} (${result})`, found !== null && found.successful === (result === 'done'));
}

for (const { id, outcome } of evidence.cases) {
  const record = await desk.case(id);
  check(`case ${id.slice(0, 8)}… is ${outcome}`, `${record.status}, ${record.outcome}` === outcome);
}

const claims = JSON.parse(await readFile('evidence/claims.json', 'utf8')) as Claim[];
const tests = (await Promise.all(['desk', 'switch'].map((name) => readFile(`contracts/${name}/src/test.rs`, 'utf8')))).join('\n');
for (const { claim, steps, tests: named } of claims) {
  const backed = steps.every((s) => evidence.steps.some(({ step }) => step === s)) && named.every((t) => tests.includes(`fn ${t}()`));
  check(`claim: ${claim}`, backed);
}

console.log(failures === 0 ? '\nEverything checked.' : `\n${failures} checks failed.`);
process.exitCode = failures === 0 ? 0 : 1;
