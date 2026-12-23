# Five minutes with Thawdesk

| Time | Do this | You will see |
|---|---|---|
| 0:00 | `npm install && npm start`, then open http://localhost:5173 | A block of ice with the USDC restricted on Stellar right now, read live |
| 0:30 | Paste any Stellar address | Each token it holds, whether it is frozen, who could freeze it, and who could take it back |
| 1:00 | **Try it with test money** | A new company, shop and token on the test network |
| 1:30 | Freeze the shop, then try to pay a supplier | A real refusal from the network |
| 2:00 | Pick an amount and sign the offer, then act as the company and try to change it | The change is refused, because the signature covers the terms |
| 2:30 | Accept | The ice clears except for the disputed part, drawn to scale |
| 3:00 | Pay the supplier, then wait for the time limit and send the held money back | The shop has everything except the bill it paid |
| 4:00 | `npm run verify` in a second terminal | Our saved run checked against the network |

## Where each score is earned

| Criterion | Look at |
|---|---|
| Working product | The route above, and `npm run prove` for a full run with new accounts |
| Innovation | README, "What is new here". The accept step is `accept` in [contracts/desk/src/lib.rs](contracts/desk/src/lib.rs) |
| Market fit | [PRD.md](PRD.md), sections 1 and 2 |
| Code quality | [THREAT_MODEL.md](THREAT_MODEL.md), [packages/client](packages/client/src) |

## If something fails

The site uses Stellar's free public test servers. They are sometimes slow. The site asks again for about eight seconds before showing an error, and every step has a button to retry.
