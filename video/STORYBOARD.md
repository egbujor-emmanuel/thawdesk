# Video storyboard

Status: waiting for approval. Nothing is recorded or rendered yet.

About 2 minutes 9 seconds, 16:9. Real screens from the real site and Stellar's public explorer. British female voice (Kokoro bf_emma). A visible cursor that moves to what the voice names, soft click sounds, quiet music. No captions.

| # | Time | Voice | On screen | Cursor |
|---|---|---|---|---|
| 1 | 0:00 | You run a shop. You hold eighty thousand dollars in a stablecoin. One customer disputes a fifty dollar payment, and the company behind the coin freezes your account. All of it. | `/try`. The gold block with 80,000 in it freezes over | Clicks "Freeze the shop", then rests on the number |
| 2 | 0:15 | You try to pay your supplier. Stellar says no. | The payment is refused, in red | Clicks "Pay a supplier 1,000", then points at the refusal |
| 3 | 0:22 | The company can only freeze everything or nothing. Thawdesk gives it a third choice. | The frozen block, with the disputed $50 as a thin red line at its right edge | Moves to the red line |
| 4 | 0:31 | The shop signs an offer. Hold the fifty dollars. Let a neutral person decide. If nobody decides in time, the money comes back. | The offer form: amount, claimant, decider, time limit | Points at each as it is named, then signs |
| 5 | 0:44 | Now suppose the company cheats. It changes fifty to one hundred, and signs. The network refuses, because the shop's signature covers the exact terms. | The changed amount, then the refusal | Clicks "Cheat: raise the amount first", points at the refusal |
| 6 | 0:58 | So it accepts the real offer, with one signature. | The ice breaks and falls away from left to right, and stops at the disputed part. The number is clear again | Clicks "Accept as the company", then keeps still |
| 7 | 1:07 | In one transaction, the account is unfrozen, and only the disputed fifty moves to a contract made for this case. | The same transaction on Stellar's explorer | Points at the unfreeze, then the transfer |
| 8 | 1:19 | The supplier gets paid. The dispute carries on without the shop's rent money inside it. | The payment goes through, then the time limit passes and the 50 returns | Clicks "Pay the supplier 1,000", then "Send the held money back" |
| 9 | 1:30 | It works with coins already on Stellar. The company gives up no control, and nobody has to ask us. The desk has no owner. | A live lookup of a real address: which coins can be frozen, and by whom | Types the address, points at two results |
| 10 | 1:45 | Every step you saw is public. One command replays the whole story, with every refusal. Another checks our record against the network. | A terminal running `npm run verify`, ending in "Everything checked" | None |
| 11 | 1:59 | It runs on Stellar's test network today. Thawdesk. Free a frozen balance, except the part in dispute. | The mark, the name and the address of the site | None |

Rules kept: no invented numbers, a refusal shown and not just the good path, and the limits said out loud (test network only).

Length of each scene follows the recorded voice, so times will move by a few seconds.
