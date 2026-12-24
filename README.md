# Thawdesk

**Free a frozen Stellar balance, except the part in dispute.**

[Open the site](https://thawdesk.vercel.app) | [Try it with test money](https://thawdesk.vercel.app/try) | [Two-minute film](https://github.com/egbujor-emmanuel/thawdesk/releases/tag/film) | [Five-minute route](JUDGES.md)

A token company on Stellar freezes an account with a single switch. The switch covers the whole balance, so one disputed $50 payment can lock $80,000. With Thawdesk, the holder and the company each sign once. One transaction unfreezes the account and moves only the disputed amount to a contract made for that case, for a limited time.

## Test it

The quickest way is [thawdesk.vercel.app/try](https://thawdesk.vercel.app/try), which needs nothing installed.

To run it yourself you need Node 22.18 or newer. No wallet, keys, `.env` file or money.

```sh
git clone https://github.com/egbujor-emmanuel/thawdesk
cd thawdesk
npm install
npm start
```

Open http://localhost:5173 and choose **Try it with test money**. In about two minutes you will freeze a test shop, watch the network refuse its payment, sign a deal, try to cheat as the company with any amount you like, and see everything except the disputed amount go free. Then you end the dispute as the decider, or let the time limit do it. Each step links to its transaction on Stellar's public test network, including the refused cheat.

The same test people then work on every other page. Open the shop's offer link and accept it as the company, or open **Find a case** and act as the decider, all without a wallet.

Or paste any Stellar address on the first page to see which of its tokens can be frozen, and by whom. That reads the live network.

| To check | Run | Time |
|---|---|---|
| The saved run's transactions exist, called what we say, and ended as recorded | `npm run verify` | 1 minute |
| The whole story works again, with new accounts | `npm run prove` | 7 minutes |
| The client | `npm test` | 5 seconds |
| Every side of a case, in a real browser on the test network (needs Chrome) | `npm run test:browser` | 7 minutes |
| The contracts (needs Rust and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli)) | `npm run contracts:test` | 2 minutes, first time |

[JUDGES.md](JUDGES.md) is a five-minute route through all of it. [REPRODUCE.md](REPRODUCE.md) covers the contracts.

## On the test network

| What | Where |
|---|---|
| Site | https://thawdesk.vercel.app |
| Desk contract | [`CBX4PHTENKYCANRB3EVF2PXDYKJSUYQUINVZVOPAA7J7JAQIL7G4PHQO`](https://stellar.expert/explorer/testnet/contract/CBX4PHTENKYCANRB3EVF2PXDYKJSUYQUINVZVOPAA7J7JAQIL7G4PHQO) |
| Every transaction from the saved run | [evidence/testnet.json](evidence/testnet.json) |

## Who it is for

- **A business paid in stablecoins** that cannot pay anyone while its balance is frozen. It opens a case and signs an offer.
- **The token company's compliance team**, who today can only freeze everything or nothing on tokens without clawback, such as USDC. They see every case about their token and accept with one signature, or several.
- **The person who disputes the payment**, whose money stays held while someone neutral decides.

Freezes that catch more than the dispute are in the news. In March 2026 an investigator reported that Circle froze the USDC of [sixteen unrelated businesses](https://www.theblock.co/news/business/2026-03-25-circle-unfreezes-usdc-395190) over one sealed civil case. That was on other networks, with the same all-or-nothing switch Stellar's assets have.

**Why a token company would sign.** It keeps the disputed money held, stops blocking money nobody disputes, and leaves the decision to someone both sides chose. In September 2025 Circle's president said the company was ["thinking through" refunds for fraud and disputes](https://finance.yahoo.com/news/circle-examines-ways-reverse-transactions-152509579.html) while still wanting payments to be final. Issuers of regulated tokens already ask for partial freezes, which is why ERC-3643 and OpenZeppelin's RWA token have them.

| Freeze | Does Thawdesk fit? |
|---|---|
| A disputed payment, a mistaken transfer, a refund claim | Yes. The amount is known and only part of the balance |
| A civil claim for a set sum | Yes, if the order allows the rest to be released |
| Stolen money that passed through an honest business | Yes, for the traced amount |
| Sanctions, or an account that is itself criminal | No. The whole account is meant to stay frozen |

On 23 December 2026 we read all 447,260 tokens on Stellar's live network. Companies could freeze balances of 104,866 of them, and 3,743 had at least one balance frozen that day, including Circle's USDC (979,527 in one account) and EURC (10,468 in one account). Many of the others are small or copy a known name, and the network keeps no reason for any freeze. The full list is in [evidence/mainnet-freezes.json](evidence/mainnet-freezes.json), and `npm run count-freezes` counts again.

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
- **The hold ends by itself.** Once the time limit passes, anyone can send the money back, and no hold is agreed for longer than 180 days. A company that freezes the vault or the holder again can delay the payment, and the payment works as soon as that freeze ends.
- **Silence counts.** A case with nothing on record from the company for 7 days stays marked that way, even if the company accepts later. A company that simply unfreezes the account should record it, which takes one click and which anyone can do. An appeal the decider ignores for 7 days ends the hold.
- **Each case has its own vault.** Freezing one does not affect another.
- **Nobody needs a link to follow a case.** The desk lists the cases for each address, so a compliance team can see everything waiting for it.
- **Nobody runs the desk.** It has no owner, no upgrade path and no fee.

The token needs no change, and the company gives up no control. That makes it usable with tokens that already exist, including those set up like USDC, where the company can freeze but cannot take money back.

### Freezes that must end

A company can go further and hand its freeze button to its own copy of [`contracts/switch`](contracts/switch/src/lib.rs). From then on, every freeze made there needs an end date and a reason on record. Once the date passes, anyone can lift it. The company still issues its token and accepts offers through the switch.

This step cannot be undone, and it has a price: the switch has no way to take money back, so a token with clawback loses that power. The company's issuing account keeps Stellar's built-in freeze until the company locks that account. It can move its role to another account, lock that one, and carry on issuing through the switch. Its cases follow it to the new account, and searching for the issuing account always finds them too. The saved run does exactly that.

## What is new here

A freeze on one of Stellar's built-in assets always covers the whole balance. Thawdesk lets part of it stay held while the rest moves, without changing the asset. Two careful signers could build part of this by hand, with a co-signed transaction and an escrow account that needs two of three signatures. Thawdesk adds what that cannot do: the decider can act alone but only inside limits both sides signed, the money can only reach the claimant or the holder (unless the token has clawback, which its company keeps), and the freeze, the silence, the appeal and the split are all on record. It does so by combining three things Stellar already has:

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
| A plain Stellar transaction signed by both sides, with a claimable balance | Unfreezes the holder and sets the disputed amount aside, with no contract | A claimable balance goes to one person or the other. It cannot be split by a neutral decider, extended within an agreed limit or appealed, and it leaves no case that shows the freeze was real or that the company stayed silent. If only a refund on a date is needed, it is simpler than Thawdesk |
| The same transaction, with an escrow account controlled by the holder, the company and a decider (any two of three) | Unfreezes the holder, and lets the decider split the money together with one side | The decider needs one side's signature every time, any two signers can send the money anywhere, and the refund date needs a second transaction signed in advance. There is no appeal and no record of the freeze or of silence |
| Clawback, on tokens that have it (USDC does not) | The company takes an exact amount from the holder and leaves the rest | The company decides alone and the money is gone at once. Nobody neutral rules on it, and nothing returns it on a date |
| [Firebreak](https://github.com/CryptoZephyr/firebreak) | Gives each borrower in a lending pool a contract of their own, so a freeze on one does not reach the others | Protects bystanders in a pool. The frozen account itself stays frozen in full |
| Circle's Refund Protocol | Escrow agreed before a payment | Does not help once a balance is frozen |

## Use it in your own app

[`packages/client`](packages/client/README.md) has no user interface. This is the whole deal:

```sh
npm install https://github.com/egbujor-emmanuel/thawdesk/releases/download/client-v0.1.0/thawdesk-client-0.1.0.tgz
```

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

`holder` and `company` are signers. `keySigner` makes one from a key, and [wallet.ts](apps/web/src/ui/wallet.ts) makes one from Varial, the wallet formerly called Freighter. On 23 December 2026 the released Varial 5.54.0 signed both sides of [this test case](https://thawdesk.vercel.app/case/9f7e231a3575ac2b6d0e19c137ad353eaff1f4986eac0a803feb1fbb00f2022c). A company that needs several signatures uses `prepareAcceptance` to get a transaction its people can sign one after another.

| Folder | Contents |
|---|---|
| `contracts/desk` | Cases, deals and their rules |
| `contracts/vault` | Holds the disputed money for one case |
| `contracts/switch` | Freezes that must end, for companies that want them |
| `packages/client` | Look up accounts, make, check and accept offers, list cases, explain refusals |
| `apps/web` | The site. Static files, no server |
| `scripts` | `prove`, `verify`, `same-code`, `deploy`, `count-freezes` |

[THREAT_MODEL.md](THREAT_MODEL.md) lists the ways someone might cheat, what stops each one, and the test that shows it.

## Where it stands

Everything above runs on Stellar's test network. The contracts are not on the live network and have not had an outside audit. No token company uses Thawdesk yet. Test tokens stand in for real ones, and nothing else is simulated.

## Licence

MIT
