# Five minutes with Thawdesk

| Time | Do this | You will see |
|---|---|---|
| 0:00 | Open https://thawdesk.vercel.app, or run `npm install && npm start` and open http://localhost:5173 | A block of ice with the USDC restricted on Stellar right now, read live |
| 0:30 | Paste any Stellar address | Each token it holds, whether it is frozen, who could freeze it, and who could take it back |
| 1:00 | **Try it with test money** | A new company, shop and token on the test network |
| 1:30 | Freeze the shop, then try to pay a supplier | A real refusal from the network |
| 2:00 | Pick an amount and sign the offer. As the company, change it to any amount and send it | The network refuses it, with a public transaction to prove it |
| 2:30 | **Open the offer link** and accept as your test company | The ice clears except for the disputed part, drawn to scale. The first page notices |
| 3:00 | Be the decider and split the money, or wait two minutes and send it back | The case closes, and its public record keeps the split |
| 3:30 | **Find a case**, then choose your test company, claimant or decider | The same case from each side |
| 4:00 | `npm run verify` in a second terminal | Each saved transaction read back from the network: what it called, and how it ended |

## Where each score is earned

| Criterion | Look at |
|---|---|
| Working product | The route above, `npm run prove` for a full run with new accounts, and `npm run test:browser` for every side in a real browser |
| Innovation | README, "What is new here". The accept step is `settle` in [contracts/desk/src/lib.rs](contracts/desk/src/lib.rs) |
| Market fit | README, "Who it is for", with a count of frozen balances on the live network. [PRD.md](PRD.md), sections 1 and 2 |
| Code quality | [THREAT_MODEL.md](THREAT_MODEL.md), [packages/client](packages/client/src) |

## If something fails

The site uses Stellar's free public test servers. They are sometimes slow. The site asks again for about eight seconds before showing an error, and every error can be tried again from the page.
