# Thawdesk: product requirements

The source of truth. Read the relevant section before changing anything.

## 1. Problem

A token company can freeze a holder's whole balance with one switch. In March 2026, on other networks, sixteen business wallets holding USDC were reported frozen over a sealed civil case ([CryptoSlate](https://cryptoslate.com/circle-usdc-freeze-power-scrutiny-wallets-stolen-funds/)). The report rests on one investigator's account. In May 2026 a federal court ordered Circle to block one Ethereum contract over one person's deposit, which locked 12,606,386 USDC. The contract's makers said over 99% of it was that deposit, so it is a weak example of a freeze catching bystanders, and the README does not use it ([The Block](https://www.theblock.co/news/markets/2026-05-30-court-ordered-circle-freeze-traps-12-6-million-in-zama-cusdc-contract-amid-overnight-finance-suit-403091)). If one $50 payment is in dispute, the other $79,950 is locked too. The holder gets no required reason, no time limit and no way to ask.

On Stellar, 3,743 of 447,260 tokens had at least one frozen balance on 23 December 2026, including Circle's USDC (979,527 in one account) and EURC (10,468 in one account). 104,866 tokens let their company freeze. Many are small or copy a known name (`evidence/mainnet-summary.json`).

The company has a problem as well. In [*Kaplan v. Circle*](https://www.courtlistener.com/opinion/11057898/kaplan-v-circle-internet-group-inc/) (2026 NY Slip Op 26202, N.Y. County, 2 Nov 2026) the court noted that an issuer asked to freeze must decide at once who is right, "at the risk of facing potential liability from the blocklisted party if it makes the wrong choice".

## 2. Who it is for

| Person | Moment | What they do next |
|---|---|---|
| A frozen business | It cannot pay suppliers today | Opens a case, signs an offer, sends the link |
| A token company's compliance desk | A complaint and an angry customer | Sees every open case about its token, reads the offer, and signs alone or with colleagues |
| The person who disputes the payment | Waiting for their $50 | Finds the case by address, and sees what is held and until when. The company can end the hold at any time |
| Any holder | Wondering who can freeze them | Pastes an address |

## 3. Flow

1. **Look up.** Any Stellar address. Shows what is frozen, what could be, by whom, and who can also take it back. No wallet.
2. **Open a case.** The contract checks the freeze itself. The company's 7-day answer clock starts.
3. **Offer.** The holder signs terms: amount, time limit, claimant, decider. The signature travels in a link.
4. **Accept.** The company adds its signature. One transaction frees the balance and moves only the disputed amount to that case's vault.
5. **End.** Time limit, early drop, ruling, or an unanswered appeal.

## 4. Rules the contract enforces

| # | Rule |
|---|---|
| R1 | No case without a real freeze of a real Stellar asset |
| R2 | No deal without both signatures on the same terms |
| R3 | The desk never becomes the token's admin |
| R4 | Each case has its own vault, and a freeze on one does not affect another |
| R5 | A ruling cannot pay out more than was held |
| R6 | No hold is agreed for longer than 180 days, and none can be extended past the agreed maximum |
| R7 | After the limit, anyone can send the money back, whatever is then in the vault. If the company has frozen the vault or the holder again, this waits until that ends |
| R8 | An unanswered appeal frees the money, and a late reply cannot undo that |
| R9 | Seven days with nothing on record counts as silence. A freeze lifted but not recorded in time counts too, because the contract cannot see it, so pages say "on record". Silence and repeat freezes stay on the record. Accepting, lifting or withdrawing late does not erase the silence |
| R10 | An offer can be accepted only while the holder is still frozen |
| R11 | Everyone named in a case can list it from the contract. A company lists the cases of its token, also after it moves its role to another account |
| R12 | A closed case keeps the split a decider made and the day it ended |

### The timed freeze switch (optional, the company chooses it)

A company can hand its freeze button to `contracts/switch`. This is a one-way step on the token. From then on:

| # | Rule |
|---|---|
| S1 | Every freeze has an end date, within the company's own published limit and never past 180 days |
| S2 | Every freeze carries the fingerprint of a written reason |
| S3 | After the end date, anyone can lift the freeze. Before it, only the company can |
| S4 | Renewing is allowed, needs a new transaction, and is counted |
| S5 | A holder's signed offer works the same way, and the company still accepts with one signature |
| S6 | The company's own address cannot be named as decider, directly or through the switch |
| S7 | A freeze record is closed only if the holder really was unfrozen, whatever desk the company names |
| S8 | The company can still issue its token. It gives up taking money back |

## 5. What it cannot do

It cannot make a company sign. It cannot stop a company freezing the holder again; it records it. A court order can still override everything here. A company that adopts the switch still has Stellar's built-in freeze power on its issuing account, until it locks that account.

It does not ask the claimant or the decider to sign before the deal. The holder is told to ask the decider first. A decider who never acts can only cause a refund to the holder on the agreed date.

It does not fit every freeze. When a whole account must stay blocked, as with sanctions, the company should not sign.

It does not guarantee the claimant anything. The company can give the held money back at any time, just as it could have lifted the freeze. The hold lasts only as long as the company stands behind the claim.

## 6. Architecture

- `contracts/desk`: cases, deals, rules. `contracts/vault`: 1.5 KB, one per case. `contracts/switch`: optional, one per company.
- `packages/client`: lookup, offers, signing. No UI, usable by a wallet or a compliance tool.
- `apps/web`: static site. Reads Stellar's public endpoints directly. No server, no database. Test people made on the Try it page stay in the visitor's own browser, so every other page can act as them.

## 7. Not in scope

Judging who is right. Storing statements: only their hashes go on-chain, and the text travels in the link.
