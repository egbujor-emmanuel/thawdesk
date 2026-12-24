# Video storyboard, version 2

Status: approved on 23 December 2026. The first cut is shown before anything is published.

About 2 minutes 35 seconds, 16:9. The problem comes first, then how each person uses it, from start to finish.

- **Voice:** Lily (ElevenLabs, British, female), as heard in the WINSHIFT trials. About 2,000 characters, inside the free plan. The free plan asks for "elevenlabs.io" in the YouTube title. If the monthly allowance has run out, Kokoro's Lily (bf_lily) is the free fallback.
- **Motion graphics:** scenes 1 to 4, a drawn overlay in scene 7, and the end card. They use the site's own colours, typeface and ice.
- **Everything else:** real screens of the real site on Stellar's test network, with a visible cursor that points to what the voice names. Soft clicks, no background music. No captions.

| # | Time | Voice | On screen |
|---|---|---|---|
| 1 | 0:00 | A shop holds eighty thousand dollars in a stablecoin. One customer disputes fifty. The company behind the coin freezes the account. Not the fifty. All eighty thousand. | **Motion graphic.** A gold bar grows to 80,000. A thin red line marks the 50, to scale. Ice crosses the whole bar |
| 2 | 0:15 | Rent, wages, suppliers. Every payment bounces. | **Motion graphic.** Three payments leave the bar, hit the ice and fall |
| 3 | 0:21 | The company has no better button. On Stellar, a freeze covers the whole balance, or none of it. Thousands of tokens have a frozen balance today. | **Motion graphic.** A switch with two positions, everything and nothing. Then the count from the live network: 3,743 tokens on 23 December 2026 |
| 4 | 0:33 | Thawdesk adds a third choice. Hold the fifty. Free the rest. Here is how each person uses it. | **Motion graphic.** The switch gains a middle position. The ice breaks and stops at the red line. The mark and name appear, then four people line up: the shop, the company, the customer, the decider |
| 5 | 0:44 | If your account is frozen, open a case. The contract checks the freeze itself. Say how much is in dispute and why, then sign. You get a link to send to the company. | `/try` as the shop: the refused payment, the amount, the signature, the link |
| 6 | 0:58 | Could the company change your fifty to five thousand? We tried. The network refuses, because your signature covers the exact amount. And that refusal is public. | Types 5,000, sends it, gets the refusal. Opens the failed transaction on Stellar's public explorer |
| 7 | 1:11 | If you are the company, open the link. It shows the amount, the reason and the dates, already checked with the network. Sign once. One transaction unfreezes the account and moves only the fifty to a contract made for this case. | `/offer` as the company: points at each line, accepts, and the ice breaks up to the red line. **Overlay:** two arrows drawn from that transaction, unfreeze and 50 |
| 8 | 1:29 | The shop pays its supplier. | The payment goes through |
| 9 | 1:33 | If you are the customer, paste your address and follow your case. Your fifty stays held while the dispute is settled. | `/cases` as the claimant, then the case page |
| 10 | 1:42 | If you are the decider, split the fifty as you judge fair, and say why. If nobody decides, the time limit passes, and anyone can send it back. | The case page as the decider: 20 to the customer, 30 back. Then the public record with the split. A second case ends by its time limit |
| 11 | 1:57 | And anyone can paste an address to see which of their tokens could be frozen, and by whom. No wallet, nothing to sign. | A live lookup on the real network |
| 12 | 2:07 | None of this is a mock-up. A script ran more than fifty steps on Stellar's test network, and one command checks every transaction. | A terminal running `npm run verify`, ending in "Everything checked" |
| 13 | 2:19 | Try every side yourself, with test money, in about two minutes. Thawdesk. Free a frozen balance, except the part in dispute. | **End card.** The mark, the name, the site and repository addresses |

Checks before the cut is shown: every number on screen is read from `evidence/`, the test network is named out loud, and scene lengths follow the recorded voice, so times will move by a few seconds.
