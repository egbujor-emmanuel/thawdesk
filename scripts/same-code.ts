// Checks that a build of this repository is, byte for byte, the code running
// on Stellar. The hashes come from the network, not from a file here.
//
//   npm run contracts:build && npm run same-code
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Desk, TESTNET } from '@thawdesk/client';

const { desk: address, switches, cases } = JSON.parse(await readFile('evidence/testnet.json', 'utf8')) as {
  desk: string; switches: string[]; cases: { id: string }[];
};
const desk = new Desk(TESTNET);
const deal = await desk.deal(cases[0]!.id);
const deployed = { desk: address, switch: switches[0]!, vault: deal!.vault };

const results = await Promise.all(Object.entries(deployed).map(async ([name, contract]) => {
  const wasm = await readFile(`target/wasm32v1-none/release/thawdesk_${name}.wasm`);
  const built = createHash('sha256').update(wasm).digest('hex');
  const running = await desk.chain.codeOf(contract);
  console.log(`${built === running ? 'same     ' : 'DIFFERENT'} ${name}\n  built here  ${built}\n  on Stellar  ${running}`);
  return built === running;
}));
process.exitCode = results.every(Boolean) ? 0 : 1;
