# Submission

Every answer for the form, kept here so it can be checked against the repository.

**Name:** Thawdesk

**One line:** Free a frozen Stellar balance, except the part in dispute.

**What it does**

A token company on Stellar freezes an account with a single switch that covers the whole balance. If one $50 payment is in question, the other $79,950 is stuck too, with no end date.

Thawdesk lets both sides agree to hold only the $50. The holder signs an offer that names the amount, a time limit and a neutral decider. The company adds one signature. A single transaction unfreezes the account and moves only the disputed amount to a contract made for that case. If nobody decides in time, anyone can send the money back. Each side finds its cases by pasting its own address, and a company that needs several signatures can collect them.

It works with tokens already issued on Stellar whose company can freeze them, with no change to the token. Two sides could set the $50 aside by hand in a shared escrow account, but the decider could then do nothing without one of them, and any two signers could send the money anywhere. Here the decider acts alone, inside limits both sides signed, and the money can only reach the claimant or the holder. The freeze, any silence, any appeal and the split stay on record.

**Who it is for:** businesses that hold stablecoins and cannot pay anyone while frozen, and the compliance teams who must choose between freezing everything and freezing nothing. On 23 December 2026, 3,743 tokens on Stellar's live network had at least one frozen balance, including Circle's USDC (979,527 in one account) and EURC (10,468 in one account).

**Why now:** in May 2026 a court ordered Circle to block one contract over one person's deposit, and 12.6 million USDC was locked, including other users' money ([The Block](https://www.theblock.co/news/markets/2026-05-30-court-ordered-circle-freeze-traps-12-6-million-in-zama-cusdc-contract-amid-overnight-finance-suit-403091)). That was on Ethereum. Stellar's assets have the same all-or-nothing switch.

**Run it:** open https://thawdesk.vercel.app/try, or run `npm install && npm start`, then open http://localhost:5173 and choose "Try it with test money". No wallet or keys. The same test people let you play the company, the holder and the decider on every other page.

**Proof on the test network:** desk contract `CBX4PHTENKYCANRB3EVF2PXDYKJSUYQUINVZVOPAA7J7JAQIL7G4PHQO`. All transactions are in `evidence/testnet.json`, and `npm run verify` checks them.

**What is not done:** no outside audit, not on the live network, no token company using it yet.

**Site:** https://thawdesk.vercel.app

**Repository:** https://github.com/egbujor-emmanuel/thawdesk

**Video:** https://github.com/egbujor-emmanuel/thawdesk/releases/tag/film (2 minutes 8 seconds)
