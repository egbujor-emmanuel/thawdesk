# Design system

## Subject
A block of ice with money inside. One small part is in dispute, and the whole block is frozen because of it. When both sides agree, the ice clears from everything except that part.

## The one bold thing
**The block is drawn to scale.** $50 of $80,000 is 0.06% of its width, which is about one pixel. The page never enlarges it without saying so. Everything else stays quiet.

The block is real 3D: angular shards that bend the number behind them, so a frozen balance is hard to read and a free one is clear. The same block serves every state: the live network total, the visitor's balance, the demo and a case page.

## Colour
| Name | Hex | Use |
|---|---|---|
| Frost | `#E3EDF1` | Page |
| Glacier | `#A9CBD8` | Edges and quiet fills |
| Ice | `#2E7C93` to `#12485A` | The frozen part of the block, with Frost text on it |
| Deep water | `#0E3440` | Text, main buttons |
| Slate | `#47636D` | Secondary text |
| Marigold | `#F2A516` | Free money, only ever a fill behind Deep water text |
| Dispute | `#C2341D` | The disputed part, and refusals |

Colour never carries meaning alone: every state is also written.

## Type
Familjen Grotesk, one family. Its squared curves suit cut ice, and its figures are clear.
| Role | Size | Weight |
|---|---|---|
| Amount on the block | clamp 2rem to 4rem | 600, tabular figures |
| Page heading | clamp 1.5rem to 2.1rem | 600 |
| Body | 1.0625rem, line height 1.55 | 400 |
| Small | 0.9rem | 400 |

Sentence case everywhere. No all-caps labels, no monospace labels, no arrows on links, no dot-separated strings.

## Layout
Left-aligned, one column of up to 1120px. The block is the full width of that column. Controls sit directly under it.
```
Thawdesk                                 Look up   How it works
┌──────────────────────────────────────────────────────────────┐
│ ice, to scale                                                │
│   979,527 USDC                                               │
└──────────────────────────────────────────────────────────────┘
What the block is showing, in one sentence.
[ Stellar address                               ] [ Look up ]
Freeze one yourself with test money
```
No cards. Records are plain rows on the page. Corners are square on the block and 4px on controls.

## Motion
GSAP. One moment only: the ice clearing from the free part, about 1.4s, left to right, stopping at the disputed part. With reduced motion it switches at once. Lenis scrolls the long reading page only.

## Mark
A square of ice with one thin red line near its right edge: the block, at small size.

## Words
Say frozen, hold, dispute, company, decider. Not issuer, trustline, authorize or clawback, except once in brackets where a developer needs it.
