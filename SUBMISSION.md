# Submission

Every answer for the form, kept here so it can be checked against the repository.

**Name:** Thawdesk

**One line:** Free a frozen Stellar balance, except the part in dispute.

**What it does**

A token company on Stellar freezes an account with a single switch that covers the whole balance. If one $50 payment is in question, the other $79,950 is stuck too, with no end date.

Thawdesk lets both sides agree to hold only the $50. The holder signs an offer that names the amount, a time limit and a neutral decider. The company adds one signature. A single transaction unfreezes the account and moves only the disputed amount to a contract made for that case. If nobody decides in time, anyone can send the money back. Each side finds its cases by pasting its own address, and a company that needs several signatures can collect them.

It works with tokens already issued on Stellar whose company can freeze them, with no change to the token. An ordinary transaction could set the $50 aside, but nobody neutral could then split it, extend it or hear an appeal, and nothing would show whether the company answered. Thawdesk keeps all of that on record, including how the money was split.

**Who it is for:** businesses that hold stablecoins and cannot pay anyone while frozen, and the compliance teams who must choose between freezing everything and freezing nothing. On 23 December 2026, 3,743 tokens on Stellar's live network had at least one frozen balance, including Circle's USDC (979,527 in one account) and EURC (10,468 in one account).

**Run it:** open https://thawdesk.vercel.app/try, or run `npm install && npm start`, then open http://localhost:5173 and choose "Try it with test money". No wallet or keys. The same test people let you play the company, the holder and the decider on every other page.

**Proof on the test network:** desk contract `CBX4PHTENKYCANRB3EVF2PXDYKJSUYQUINVZVOPAA7J7JAQIL7G4PHQO`. All transactions are in `evidence/testnet.json`, and `npm run verify` checks them.

**What is not done:** no outside audit, not on the live network, no token company using it yet.

**Site:** https://thawdesk.vercel.app

**Repository:** https://github.com/egbujor-emmanuel/thawdesk

**Video:** added when it is ready.
