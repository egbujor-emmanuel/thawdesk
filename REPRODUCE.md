# Reproduce it

From a clean clone. Steps 1 and 2 need only Node 22.18 or newer.

**1. Site and client**

```sh
npm ci
npm run typecheck
npm test
npm run build
```

**2. Test network**

```sh
npm run verify    # checks evidence/testnet.json against Stellar
npm run prove     # plays the whole story again and replaces that file
npm run test:browser   # every side of a case in Google Chrome
```

**3. Contracts**

Install [Rust](https://rustup.rs) and [Stellar CLI 30.0.1](https://github.com/stellar/stellar-cli/releases/tag/v30.0.1), then:

```sh
npm run contracts:test
npm run same-code   # compares your build, byte for byte, with the contracts running on Stellar
```

`rust-toolchain.toml` names the Rust version that built the deployed contracts, and Rust fetches it by itself.

On Windows without Visual Studio's build tools, use Rust's GNU toolchain: `rustup set default-host x86_64-pc-windows-gnu`.

**4. Your own copy (optional)**

```sh
npm run contracts:build
npm run deploy -- --desk
```

This uploads the contracts from your build to the test network, paid for by a new test account, and prints the desk's address. Put it in `packages/client/src/config.ts`.
