import { useEffect, useRef, useState } from 'react';
import {
  DAY, Desk, RefusedOnChain, TESTNET, acceptOffer, encodeOffer, formatAmount, parseAmount, pay, rehearse, setFrozen, share, signOffer,
  type Offer, type Receipt, type Rehearsal,
} from '@thawdesk/client';
import { IceBlock } from '../ice/IceBlock.tsx';
import type { BlockState } from '../ice/scene.ts';
import { DealForm, type Dispute } from '../ui/DealForm.tsx';
import { Problem, TxLink, useNow } from '../ui/parts.tsx';
import { Link, useTitle } from '../ui/router.tsx';
import { useTask } from '../ui/useTask.ts';

const BALANCE = parseAmount('80000');
const BILL = parseAmount('1000');
const HOLD_SECONDS = 60;
/** The network's clock can trail this one by a few seconds. */
const CLOCK_SLACK = 6;
/** An offer this close to its end is signed again, so reading slowly is fine. */
const TOO_CLOSE = 20;

type Stage = 'setup' | 'free' | 'frozen' | 'refused' | 'offered' | 'held' | 'paid' | 'returned';
const CHEAT = 'Refused: company tried to hold';
interface Line { readonly text: string; readonly tx?: string; readonly refused?: boolean }

const HEADINGS: Record<Stage, string> = {
  setup: 'Creating a test company and a test shop. This takes about 15 seconds.',
  free: 'The shop has 80,000 in test dollars, and it can spend all of it.',
  frozen: 'The company froze the shop. All 80,000 is stuck.',
  refused: 'The network refused the payment. Now offer the company a deal.',
  offered: 'The shop has signed its offer. Now you are the company.',
  held: 'Only the disputed part is held. The rest is free.',
  paid: 'The shop is paying its bills again while the dispute is decided.',
  returned: 'The time limit passed and the held money went back.',
};

/** A share this small is only a line on the block, so say where to look. */
const THIN = 0.004;
function scaleNote(amount: bigint): string {
  const part = `${formatAmount(amount)} of ${formatAmount(BALANCE)}`;
  return share(amount, BALANCE) < THIN ? `${part} is only the thin red line on the right edge.` : `the red part is ${part}.`;
}

export function Rehearse() {
  useTitle('Try it with test money');
  const desk = useRef<Desk>(null);
  desk.current ??= new Desk(TESTNET);
  const [stage, setStage] = useState<Stage>('setup');
  const [people, setPeople] = useState<Rehearsal | null>(null);
  const [balance, setBalance] = useState(BALANCE);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [lines, setLines] = useState<readonly Line[]>([]);
  const { busy, error, run } = useTask();
  const started = useRef(false);
  /** Kept if signing fails, so trying again does not open a second case. */
  const opened = useRef<string | null>(null);

  const add = (line: Line) => setLines((all) => [...all, line]);
  const setUp = () => run('setup', async () => {
    const made = await rehearse(desk.current!.chain, BALANCE);
    setPeople(made);
    add({ text: 'Test company, shop and token created', tx: made.setup.hash });
    setStage('free');
  });
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    setUp();
  }, []);

  /** Runs a step that must work, then moves on. */
  const step = (text: string, action: () => Promise<Receipt>, next: Stage, after?: () => void) => run(text, async () => {
    const { hash } = await action();
    add({ text, tx: hash });
    after?.();
    setStage(next);
  });

  const now = useNow(stage === 'held' || stage === 'paid');
  const wait = offer ? Math.max(0, offer.terms.until + CLOCK_SLACK - now) : 0;
  const block: BlockState = {
    amount: stage === 'setup' ? '' : `${formatAmount(balance)} test dollars`,
    disputedShare: offer ? share(offer.terms.amount, BALANCE) : 0,
    ice: stage === 'frozen' || stage === 'refused' || stage === 'offered' ? 'all' : stage === 'held' || stage === 'paid' ? 'disputed' : 'none',
  };

  return (
    <main>
      <IceBlock state={block} description={HEADINGS[stage]} />
      <div className="split">
        <div className="words">
          <h1 aria-live="polite">{HEADINGS[stage]}</h1>
          {offer && stage !== 'returned' && <p className="note">Drawn to scale: {scaleNote(offer.terms.amount)}</p>}
          <div className="step">{people ? controls(people) : error && <button onClick={setUp}>Try again</button>}</div>
          <Problem>{error}</Problem>
        </div>
        {lines.length > 0 && (
          <section>
            <h2>What just happened on the network</h2>
            <ol className="log">
              {lines.map((l, i) => <li key={i} className={l.refused ? 'refused' : undefined}>{l.tx ? <TxLink hash={l.tx}>{l.text}</TxLink> : l.text}</li>)}
            </ol>
            {offer && <p><Link to={`/case/${offer.caseId}`}>See this case as the public sees it</Link></p>}
          </section>
        )}
      </div>
    </main>
  );

  function controls(p: Rehearsal) {
    const canCheat = offer !== null && offer.terms.amount < BALANCE && !lines.some((l) => l.text.startsWith(CHEAT));
    const { chain } = desk.current!;
    const working = busy !== null;
    switch (stage) {
      case 'free':
        return <button disabled={working} onClick={() => step('Company froze the shop', () => setFrozen(chain, p.company, p.token, p.holder.address, true), 'frozen')}>{working ? 'Freezing' : 'Freeze the shop'}</button>;
      case 'frozen':
        return <button disabled={working} onClick={() => run('pay', async () => {
          try {
            await pay(chain, p.holder, p.supplier.address, p.asset, BILL);
            throw new Error('The payment went through, which should not happen while frozen.');
          } catch (caught) {
            if (!(caught instanceof RefusedOnChain)) throw caught;
            add({ text: 'Refused: shop tried to pay a supplier 1,000', tx: caught.hash, refused: true });
            setStage('refused');
          }
        })}>{working ? 'Paying' : 'Pay a supplier 1,000'}</button>;
      case 'refused':
        return <DealForm balance={BALANCE} busy={working} label={working ? 'Opening a case and signing' : 'Sign the offer as the shop'} onSubmit={(d) => makeOffer(p, d)} />;
      case 'offered':
        return (
          <>
            <button disabled={working} onClick={() => step('Company added its signature, which freed the rest', async () => acceptOffer(desk.current!, p.company, await fresh(p)), 'held', () => setBalance(BALANCE - offer!.terms.amount))}>{busy?.startsWith('Company') ? 'Signing' : 'Accept as the company'}</button>
            {canCheat && <button className="plain" disabled={working} onClick={() => cheat(p)}>{busy === 'cheat' ? 'Trying' : 'Cheat: raise the amount first'}</button>}
          </>
        );
      case 'held':
        return balance >= BILL
          ? <button disabled={working} onClick={() => step('Shop paid a supplier 1,000', () => pay(chain, p.holder, p.supplier.address, p.asset, BILL), 'paid', () => setBalance((b) => b - BILL))}>{working ? 'Paying' : 'Pay the supplier 1,000'}</button>
          : returnButton(p, working);
      case 'paid':
        return returnButton(p, working);
      case 'returned':
        return <button onClick={() => location.reload()}>Start again</button>;
      default:
        return null;
    }
  }

  function returnButton(p: Rehearsal, working: boolean) {
    const label = wait > 0 ? `Held for ${wait} more seconds` : working ? 'Sending back' : 'Send the held money back';
    return <button disabled={working || wait > 0} onClick={() => step('A stranger sent the held money back, as anyone may', () => desk.current!.release(p.supplier, offer!.caseId), 'returned', () => setBalance((b) => b + offer!.terms.amount))}>{label}</button>;
  }

  function termsFor(p: Rehearsal, amount: bigint) {
    const start = Math.floor(Date.now() / 1000);
    return { amount, until: start + HOLD_SECONDS, latest: start + DAY, claimant: p.claimant.address, decider: p.decider.address };
  }

  /** The offer, signed again if its hold would end too soon. */
  async function fresh(p: Rehearsal): Promise<Offer> {
    const current = offer!;
    if (current.terms.until - Math.floor(Date.now() / 1000) > TOO_CLOSE) return current;
    const again = await signOffer(desk.current!, p.holder, current.caseId, current.statement, termsFor(p, current.terms.amount));
    setOffer(again);
    add({ text: 'Shop signed the same offer again, because the first one was about to run out' });
    return again;
  }

  function makeOffer(p: Rehearsal, { amount, statement }: Dispute) {
    run('offer', async () => {
      const id = opened.current ?? await openCase(p, statement);
      const signed = await signOffer(desk.current!, p.holder, id, statement, termsFor(p, amount));
      setOffer(signed);
      add({ text: `Shop signed an offer that fits in a link of ${encodeOffer(signed).length.toLocaleString('en-US')} characters` });
      setStage('offered');
    });
  }

  async function openCase(p: Rehearsal, statement: string) {
    const { hash, value } = await desk.current!.open(p.holder, p.token, statement);
    opened.current = value;
    add({ text: 'Shop opened a case, and the contract confirmed the freeze', tx: hash });
    return value;
  }

  function cheat(p: Rehearsal) {
    run('cheat', async () => {
      const honest = await fresh(p);
      const doubled = honest.terms.amount * 2n;
      const amount = doubled > BALANCE ? BALANCE : doubled;
      const refusal = await acceptOffer(desk.current!, p.company, { ...honest, terms: { ...honest.terms, amount } }).then(() => null, (e: unknown) => e);
      if (!refusal) throw new Error('The changed offer was accepted, which should never happen.');
      if (!(refusal instanceof Error) || !/signature/.test(refusal.message)) throw refusal;
      add({ text: `${CHEAT} ${formatAmount(amount)}, but the shop signed for ${formatAmount(honest.terms.amount)}`, refused: true });
    });
  }
}
