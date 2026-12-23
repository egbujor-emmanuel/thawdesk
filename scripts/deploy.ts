// Uploads the contracts to Stellar's test network and, with --desk, creates a
// new desk. Uses a throwaway account, so it needs no keys. Run
// `npm run contracts:build` first, then copy the results to
// packages/client/src/config.ts.
//
//   node scripts/deploy.ts [--desk]
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Address, Keypair, Operation, hash, nativeToScVal } from '@stellar/stellar-sdk';
import { Chain, TESTNET, keySigner, toHex } from '@thawdesk/client';

const chain = new Chain(TESTNET);
const payer = keySigner(Keypair.random(), TESTNET.passphrase);
await chain.rpc.fundAddress(payer.address);

async function upload(name: string): Promise<Uint8Array> {
  const wasm = await readFile(`target/wasm32v1-none/release/thawdesk_${name}.wasm`);
  const { hash: tx } = await chain.invoke(payer, Operation.uploadContractWasm({ wasm }));
  const code = hash(wasm);
  console.log(`${name.padEnd(7)}${toHex(code)}  ${wasm.length} bytes  tx ${tx}`);
  return code;
}

const vault = await upload('vault');
const desk = await upload('desk');
await upload('switch');

if (process.argv.includes('--desk')) {
  const { value } = await chain.invoke<string>(payer, Operation.createCustomContract({
    address: new Address(payer.address), wasmHash: desk, salt: randomBytes(32), constructorArgs: [nativeToScVal(vault, { type: 'bytes' })],
  }), [payer]);
  console.log(`New desk: ${value}`);
}
