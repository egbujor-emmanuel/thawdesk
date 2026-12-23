import { TESTNET } from '@thawdesk/client';
import evidence from '../../../../evidence/testnet.json';
import { AccountLink, TxLink } from '../ui/parts.tsx';
import { Link, useTitle } from '../ui/router.tsx';
import { useSmoothScroll } from '../ui/useSmoothScroll.ts';

interface Step { readonly step: string; readonly result: string; readonly tx?: string; readonly reason?: string }

const steps: readonly Step[] = evidence.steps;
const refusals = steps.filter((s) => s.result === 'refused').length;
const ranOn = new Date(evidence.ranAt).toLocaleDateString('en-GB', { dateStyle: 'long' });

/** What each saved case shows. Falls back to the contract's own words. */
const CASES: Readonly<Record<string, string>> = {
  'Closed, Expired': "The shop's case. The time ran out and 50 went back.",
  'Closed, Ruled': "The supplier's first case. The decider split 10 between both sides.",
  'Closed, Dropped': "The supplier's second case, under a freeze with an end date. The company gave 6 back early.",
};

export function HowItWorks() {
  useTitle('How it works');
  useSmoothScroll();
  return (
    <main className="reading">
      <h1>How a frozen balance gets free</h1>
      <p>On Stellar, a token company freezes an account with a single switch. The switch covers the whole balance, whatever the reason, and nothing on the network says when it ends. Thawdesk gives both sides a third choice between frozen and free.</p>

      <h2>From freeze to free</h2>
      <ol className="steps">
        <li><strong>The holder opens a case.</strong> The contract looks at the token itself to confirm the freeze, so nobody can file a false one. The company now has 7 days to answer, and silence stays on the record.</li>
        <li><strong>The holder signs an offer.</strong> It names the disputed amount, a time limit, who claims the money and a neutral decider. The signature travels inside a link and covers those exact terms.</li>
        <li><strong>The company adds its signature.</strong> One transaction unfreezes the account and moves only the disputed amount to a contract made for that case. If any part fails, all of it fails.</li>
        <li><strong>The dispute ends.</strong> The decider splits the held amount, or the company drops its claim, or the time limit passes and anyone may send the money back.</li>
      </ol>

      <h2>What the contract will not allow</h2>
      <ul>
        <li>A ruling that pays out more than was held.</li>
        <li>A hold longer than both sides agreed, or longer than 180 days.</li>
        <li>An appeal that is ignored. After 7 days without an answer, the money can go back.</li>
        <li>One case getting in the way of another. Each has its own contract, so freezing one leaves the rest working.</li>
      </ul>

      <h2>What stays with the company</h2>
      <p>The company keeps its freeze switch and never hands control to Thawdesk. It cannot be made to accept an offer, and it can freeze the account again later. If it does, anyone can put that on the case's record. Courts still outrank all of this.</p>

      <h2>Freezes that must end</h2>
      <p>A company can go one step further and hand its freeze button to a small contract of its own. From then on each freeze made there needs an end date and a reason on record, and once the date passes anyone can lift it. The company sets its own limit, up to 180 days, and still accepts offers with one signature. Its issuing account keeps Stellar's built-in freeze power until the company locks that account.</p>

      <h2>Why a company would sign</h2>
      <p>A company asked to freeze has to choose a side at once. A New York judge described the problem in November 2026: an issuer would act "at the risk of facing potential liability from the blocklisted party if it makes the wrong choice". Holding only the disputed sum protects the person claiming it without locking up everything else.</p>
      <p className="note">Quoted from <cite>Kaplan v. Circle</cite>, New York County, Index No. 650459/2026.</p>

      <h2>A full run on the test network</h2>
      <p>On {ranOn} a script played every side of {evidence.cases.length} cases, {steps.length} steps in all. The network refused {refusals} of them, as it should. Every link opens a public record. Refusals without a link were caught before sending, so they left none. Running <code>npm run prove</code> does all of it again with new accounts.</p>
      <p>The cases it made are still there to read:</p>
      <ul>
        {evidence.cases.map(({ id, outcome }) => <li key={id}><Link to={`/case/${id}`}>{CASES[outcome] ?? outcome}</Link></li>)}
      </ul>
      <ol className="log">
        {steps.map((s, i) => (
          <li key={i} className={s.result === 'refused' ? 'refused' : undefined}>
            {s.result === 'refused' && 'Refused: '}{s.tx ? <TxLink hash={s.tx}>{s.step}</TxLink> : s.step}
            {s.reason && <small>{s.reason}</small>}
          </li>
        ))}
      </ol>

      <h2>For developers</h2>
      <p>The desk is <AccountLink address={TESTNET.desk!}>a contract on Stellar's test network</AccountLink>. Running <code>npm run verify</code> checks its code and every transaction above against the network. It works with any token issued on Stellar whose company can freeze it, and needs no change to that token. A wallet or a compliance tool can use the same package as this site.</p>
      <p><Link to="/try" className="button">Try it with test money</Link></p>
    </main>
  );
}
