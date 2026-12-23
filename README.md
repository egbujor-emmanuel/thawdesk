# Thawdesk

**Free a frozen Stellar balance, except the part in dispute.**

A token company on Stellar freezes an account with a single switch. The switch covers the whole balance, so one disputed $50 payment can lock $80,000. With Thawdesk, the holder and the company each sign once. One transaction unfreezes the account and moves only the disputed amount to a contract made for that case, for a limited time.

## Test it

You need Node 22.12 or newer. No wallet, keys, `.env` file or money.

```sh
npm install
npm start
```

Open http://localhost:5173 and choose **Try it with test money**. In about two minutes you will freeze a test shop, watch the network refuse its payment, sign a deal, try to cheat as the company, and see everything except the disputed amount go free. Each step links to its transaction on Stellar's public test network.

Or paste any Stellar address on the first page to see which of its tokens can be frozen, and by whom. That reads the live network.

| To check | Run | Time |
|---|---|---|
| Our saved test run is real | `npm run verify` | 30 seconds |
| The whole story works again, with new accounts | `npm run prove` | 6 minutes |
| The client | `npm test` | 5 seconds |
| The contracts (needs Rust and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli)) | `npm run contracts:test` | 2 minutes, first time |

[JUDGES.md](JUDGES.md) is a five-minute route through all of it. [REPRODUCE.md](REPRODUCE.md) covers the contracts.

## On the test network

| What | Where |
|---|---|
| Desk contract | [`CCYG4SBPEEF4E22EPTDZRCGSHQ4LH5J4P3Y7AVC235SV6BJP6NYQDHDZ`](https://stellar.expert/explorer/testnet/contract/CCYG4SBPEEF4E22EPTDZRCGSHQ4LH5J4P3Y7AVC235SV6BJP6NYQDHDZ) |
| Every transaction from the saved run | [evidence/testnet.json](evidence/testnet.json) |

## How it works

```mermaid
sequenceDiagram
    participant H as Holder (frozen)
    participant D as Desk contract
    participant C as Token company
    participant V as Vault for this case
    H->>D: Open a case. The desk checks the freeze itself
    H-->>C: Signed offer, inside a link
    C->>D: Accept, with one signature
    Note over D,V: One transaction. If any part fails, all of it fails
    D->>H: Unfreeze
    D->>V: Move only the disputed amount
    Note over V: Ends by ruling, early return,<br/>ignored appeal or time limit
    V->>H: Whatever the claimant is not owed
```

- **Both must agree to the same terms.** The holder's signature covers the amount, the time limit, the claimant and the decider. If the company changes 50 to 5,000, the network refuses it.
- **Money cannot get stuck.** Once the time limit passes, anyone can send it back. No hold lasts longer than 180 days.
- **Appeals must be answered.** After 7 days of silence, anyone can return the money.
- **Each case has its own vault.** Freezing one does not affect another.
- **Nobody runs the desk.** It has no owner, no upgrade path and no fee.

The token needs no change, and the company gives up no control. That makes it usable with tokens that already exist, including those set up like USDC, where the company can freeze but cannot take money back.

### Freezes that must end

A company can go further and hand its freeze button to its own copy of [`contracts/switch`](contracts/switch/src/lib.rs). From then on, every freeze made there needs an end date and a reason on record. Once the date passes, anyone can lift it. The company cannot undo this step.

## What is new here

A freeze on one of Stellar's built-in assets always covers the whole balance. Thawdesk lets part of it stay held while the rest moves, without changing the asset, by combining three things Stellar already has:

1. The built-in token contract, which reports freezes and lets the company lift one from a contract call.
2. Signed authorizations, so a holder can sign first and the company can finish later, in one transaction.
3. Contracts that create contracts, so every case gets a vault of its own.

Related work, and how it differs:

| Project | What it does | Difference |
|---|---|---|
| [Habeas](https://github.com/Prashant-Mishra-12569/habeas) | Puts a public case, a deadline and a reviewer in front of freezes and clawbacks on Stellar | The company must hand over control of its token, and the whole balance stays frozen during a case. Thawdesk frees everything but the disputed amount, and the holder can start it. Our optional switch covers some of the same ground as Habeas |
| OpenZeppelin's RWA token for Stellar | Freezes part of a balance | Only for tokens built on it, not for existing assets |
| ERC-3643 | Same, on Ethereum | Same |
| ERC-20R (Stanford, 2022) | Transfers that can be reversed after a dispute | Needs a new kind of token |
| Circle's Refund Protocol | Escrow agreed before a payment | Does not help once a balance is frozen |

## Use it in your own app

`packages/client` has no user interface. This is the whole deal:

```ts
import { DAY, Desk, TESTNET, acceptOffer, decodeOffer, encodeOffer, parseAmount, signOffer } from '@thawdesk/client';

const desk = new Desk(TESTNET);
const now = Math.floor(Date.now() / 1000);

// The holder's side
const { value: caseId } = await desk.open(holder, token, statement);
const link = encodeOffer(await signOffer(desk, holder, caseId, statement, {
  amount: parseAmount('50'), until: now + 30 * DAY, latest: now + 60 * DAY, claimant, decider,
}));

// The company's side
await acceptOffer(desk, company, decodeOffer(link));
```

`holder` and `company` are signers. `keySigner` makes one from a key, and [wallet.ts](apps/web/src/ui/wallet.ts) makes one from Varial, the wallet formerly called Freighter.

| Folder | Contents |
|---|---|
| `contracts/desk` | Cases, deals and their rules |
| `contracts/vault` | Holds the disputed money for one case |
| `contracts/switch` | Freezes that must end, for companies that want them |
| `packages/client` | Look up accounts, make and accept offers, explain refusals |
| `apps/web` | The site. Static files, no server |
| `scripts` | `prove`, `verify`, `deploy`, `count-freezes` |

[THREAT_MODEL.md](THREAT_MODEL.md) lists the ways someone might cheat, what stops each one, and the test that shows it.

## Where it stands

Everything above runs on Stellar's test network. The contracts are not on the live network and have not had an outside audit. No token company uses Thawdesk yet. Test tokens stand in for real ones, and nothing else is simulated.

## Licence

MIT
