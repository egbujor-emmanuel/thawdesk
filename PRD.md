# Thawdesk: product requirements

The source of truth. Read the relevant section before changing anything.

## 1. Problem

A token company can freeze a holder's whole balance with one switch. On 23 March 2026 a group of businesses reported their USDC wallets frozen over a civil case whose details were sealed. If one $50 payment is in dispute, the other $79,950 is locked too. The holder gets no required reason, no time limit and no way to ask.

The company has a problem as well. In *Kaplan v. Circle* (N.Y. County, 2 Nov 2026) the court noted that an issuer asked to freeze must decide at once who is right, "at the risk of facing potential liability from the blocklisted party if it makes the wrong choice".

## 2. Who it is for

| Person | Moment | What they do next |
|---|---|---|
| A frozen business | It cannot pay suppliers today | Opens a case, signs an offer, sends the link |
| A token company's compliance desk | A complaint and an angry customer | Reads the offer and adds one signature |
| The person who disputes the payment | Waiting for their $50 | Knows the money is held and when it is decided |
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
| R6 | No hold past the agreed maximum, or past 180 days |
| R7 | After the limit, anyone can send the money back |
| R8 | An unanswered appeal frees the money, and a late reply cannot undo that |
| R9 | Silence and repeat freezes stay on the record |

## 5. What it cannot do

It cannot make a company sign. It cannot stop a company freezing the holder again; it records it. A court order can still override everything here.

## 6. Architecture

- `contracts/desk`: cases, deals, rules. `contracts/vault`: 1.5 KB, one per case.
- `packages/client`: lookup, offers, signing. No UI, usable by a wallet or a compliance tool.
- `apps/web`: static site. Reads Stellar's public endpoints directly. No server, no database, no keys.

## 7. Not in scope

Judging who is right. Storing statements: only their hashes go on-chain, and the text travels in the link.
