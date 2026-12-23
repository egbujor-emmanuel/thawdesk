# Submission

Every answer for the form, kept here so it can be checked against the repository.

**Name:** Thawdesk

**One line:** Free a frozen Stellar balance, except the part in dispute.

**What it does**

A token company on Stellar freezes an account with a single switch that covers the whole balance. If one $50 payment is in question, the other $79,950 is stuck too, with no end date.

Thawdesk lets both sides agree to hold only the $50. The holder signs an offer that names the amount, a time limit and a neutral decider. The company adds one signature. A single transaction unfreezes the account and moves only the disputed amount to a contract made for that case. If nobody decides in time, anyone can send the money back.

It works with tokens already issued on Stellar whose company can freeze them, with no change to the token. Companies that want to go further can give their freeze button to a contract that makes every freeze end.

**Who it is for:** businesses that hold stablecoins and cannot pay anyone while frozen, and the compliance teams who must choose between freezing everything and freezing nothing.

**Run it:** `npm install && npm start`, then open http://localhost:5173 and choose "Try it with test money". No wallet or keys.

**Proof on the test network:** desk contract `CCYG4SBPEEF4E22EPTDZRCGSHQ4LH5J4P3Y7AVC235SV6BJP6NYQDHDZ`. All transactions are in `evidence/testnet.json`, and `npm run verify` checks them.

**What is not done:** no outside audit, not on the live network, no token company using it yet.

**Repository, site and video:** added when published.
