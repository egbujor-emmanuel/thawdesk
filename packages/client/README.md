# @thawdesk/client

Free a frozen Stellar balance, except the part in dispute. Works in Node 22.18 or newer and in browsers. No server and no API key.

```sh
npm install https://github.com/egbujor-emmanuel/thawdesk/releases/download/client-v0.1.0/thawdesk-client-0.1.0.tgz
```

```ts
import { DAY, Desk, TESTNET, acceptOffer, casesFor, decodeOffer, encodeOffer, lookUp, parseAmount, prepareAcceptance, signOffer } from '@thawdesk/client';

const desk = new Desk(TESTNET);
const now = Math.floor(Date.now() / 1000);

// A wallet: warn someone, or show who could freeze them
const { holdings } = await lookUp(TESTNET, address);

// The frozen holder: open a case and sign an offer that fits in a link
const { value: caseId } = await desk.open(holder, token, statement);
const offer = await signOffer(desk, holder, caseId, statement, {
  amount: parseAmount('50'), until: now + 30 * DAY, latest: now + 60 * DAY, claimant, decider,
});
const link = encodeOffer(offer);

// The company: see its open cases, check an offer, accept it
const { cases } = await casesFor(desk, companyAddress);
await prepareAcceptance(desk, companyAddress, decodeOffer(link)); // throws, with the reason, if it would fail
await acceptOffer(desk, company, decodeOffer(link));
```

`holder` and `company` are signers: anything with `address`, `signEntry` and `signTransaction`. `keySigner` makes one from a key. A company that needs several signatures passes round the text from `prepareAcceptance`, then sends it with `desk.chain.submit`.

| Need | Use |
|---|---|
| Who can freeze this account, and what is frozen now | `lookUp`, `assetTotals` |
| Everything an address is involved in | `casesFor` |
| One case, its deal, and whether the company stayed silent | `desk.case`, `desk.deal`, `desk.unanswered` |
| Rule, extend, appeal, give back | `desk.rule`, `desk.extend`, `desk.appeal`, `desk.release`, `desk.dropClaim` |
| Freezes that must end | `FreezeSwitch` |

Amounts are `bigint`, in units of 0.0000001. Every refusal is a `DeskError` with a message a person can act on. The desk runs on Stellar's test network.
