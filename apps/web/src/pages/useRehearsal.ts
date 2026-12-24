import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DAY, Desk, RefusedOnChain, TESTNET, acceptOffer, decodeOffer, encodeOffer, formatAmount, historyOf, parseAmount, pay, peopleFrom, rehearse, setFrozen, signOffer, tryChangedTerms,
  type Offer, type Receipt, type Rehearsal,
} from '@thawdesk/client';
import type { Dispute } from '../ui/DealForm.tsx';
import { keepPeople } from '../ui/practice.ts';
import { useTask } from '../ui/useTask.ts';

export const BALANCE = parseAmount('80000');
export const BILL = parseAmount('1000');
const HOLD_SECONDS = 120;
/** The network's clock can trail this one by a few seconds. */
const CLOCK_SLACK = 6;
/** An offer this close to its end is signed again, so reading slowly is fine. */
const TOO_CLOSE = 60;
const CHECK_EVERY_MS = 10_000;
const PROGRESS = 'thawdesk:try';

export type Stage = 'setup' | 'free' | 'frozen' | 'refused' | 'offered' | 'held' | 'returned' | 'ruled';
export interface Line { readonly text: string; readonly tx?: string; readonly refused?: boolean }
type People = Omit<Rehearsal, 'setup'>;

interface Progress { readonly stage: Stage; readonly keys: Rehearsal['keys']; readonly balance: string; readonly offer: string | null; readonly caseId: string | null; readonly lines: readonly Line[] }

function savedProgress(): Progress | null {
  try {
    return JSON.parse(sessionStorage.getItem(PROGRESS) ?? 'null') as Progress | null;
  } catch {
    // Unreadable progress means starting fresh.
    return null;
  }
}

function saveProgress(progress: Progress) {
  try {
    sessionStorage.setItem(PROGRESS, JSON.stringify(progress));
  } catch {
    // Without storage, only going Back loses your place.
  }
}

const seconds = () => Math.floor(Date.now() / 1000);

/** Every step of the practice run, each a real transaction on the test network. */
export function useRehearsal() {
  const desk = useRef<Desk>(null);
  desk.current ??= new Desk(TESTNET);
  const { chain } = desk.current;
  const before = useRef<Progress | null | undefined>(undefined);
  if (before.current === undefined) before.current = savedProgress();
  const saved = before.current;

  const [stage, setStage] = useState<Stage>(saved?.stage ?? 'setup');
  const [people, setPeople] = useState<People | null>(() => (saved ? peopleFrom(chain, saved.keys) : null));
  const [balance, setBalance] = useState(() => (saved ? BigInt(saved.balance) : BALANCE));
  const [offer, setOffer] = useState<Offer | null>(() => (saved?.offer ? decodeOffer(saved.offer) : null));
  /** Kept if signing fails, so trying again does not open a second case. */
  const [caseId, setCaseId] = useState<string | null>(saved?.caseId ?? null);
  const [lines, setLines] = useState<readonly Line[]>(saved?.lines ?? []);
  const { busy, error, run } = useTask();
  const started = useRef(false);

  const add = useCallback((line: Line) => setLines((all) => [...all, line]), []);
  const readBalance = useCallback(async (p: People) => setBalance(await desk.current!.balanceOf(p.token, p.holder.address)), []);

  const setUp = useCallback(() => run('setup', async () => {
    const made = await rehearse(chain, BALANCE);
    keepPeople(made.keys);
    setPeople(made);
    add({ text: 'Test company, shop and token created', tx: made.setup.hash });
    setStage('free');
  }), [add, chain, run]);

  useEffect(() => {
    if (started.current || people) return;
    started.current = true;
    setUp();
  }, [people, setUp]);

  useEffect(() => {
    if (people) saveProgress({ stage, keys: people.keys, balance: balance.toString(), offer: offer && encodeOffer(offer), caseId, lines });
  }, [stage, people, balance, offer, caseId, lines]);

  const sign = useCallback(async (p: People, id: string, statement: string, amount: bigint) => {
    const start = seconds();
    return signOffer(desk.current!, p.holder, id, statement, {
      amount, until: start + HOLD_SECONDS, latest: start + DAY, claimant: p.claimant.address, decider: p.decider.address,
    });
  }, []);

  /** The offer, signed again with the same amount if its hold would end too soon. */
  const fresh = useCallback(async (p: People, current: Offer): Promise<Offer> => {
    if (current.terms.until - seconds() > TOO_CLOSE) return current;
    const again = await sign(p, current.caseId, current.statement, current.terms.amount);
    setOffer(again);
    return again;
  }, [sign]);

  /** Notices what was done from another page, and keeps the offer from running out while it is read. */
  const catchUp = useCallback(async (p: People, current: Offer, at: Stage) => {
    const record = await desk.current!.case(current.caseId);
    if (at === 'offered' && record.status === 'Open') return void (await fresh(p, current));
    if (record.status === 'Open' || (record.status === 'Held' && at === 'held')) return;
    const deal = await desk.current!.deal(current.caseId);
    if (deal && deal.terms.until !== current.terms.until) setOffer({ ...current, terms: deal.terms });
    await readBalance(p);
    const held = record.status === 'Held';
    // Stellar's servers list a new transaction a moment late. The step counts without its link.
    const events = await historyOf(desk.current!, record).catch(() => []);
    const tx = (held ? events.find(({ name }) => name === 'settled') : events.at(-1))?.tx;
    add({ text: held ? 'Company accepted the offer on another page' : 'The case was ended on another page', ...(tx && { tx }) });
    setStage(held ? 'held' : record.outcome === 'Ruled' ? 'ruled' : 'returned');
  }, [add, fresh, readBalance]);

  useEffect(() => {
    if (!people || !offer || busy || (stage !== 'offered' && stage !== 'held')) return;
    // A failed check is repeated by the next one, so it is not worth an error.
    let checking = false;
    const check = async () => {
      if (document.hidden || checking) return;
      checking = true;
      await catchUp(people, offer, stage).catch(() => undefined);
      checking = false;
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    window.addEventListener('focus', check);
    return () => { clearInterval(timer); window.removeEventListener('focus', check); };
  }, [busy, catchUp, offer, people, stage]);

  /** Runs a step that must work, then moves on. */
  const step = (label: string, text: string, action: () => Promise<Receipt>, next: Stage) => run(label, async () => {
    const { hash } = await action();
    add({ text, tx: hash });
    await readBalance(people!);
    setStage(next);
  });

  const p = people!;
  const actions = {
    freeze: () => step('freeze', 'Company froze the shop', () => setFrozen(chain, p.company, p.token, p.holder.address, true), 'frozen'),
    payWhileFrozen: () => run('pay', async () => {
      const refusal: unknown = await pay(chain, p.holder, p.supplier.address, p.asset, BILL).then(() => null, (e: unknown) => e);
      if (!(refusal instanceof RefusedOnChain)) throw refusal ?? new Error('The payment went through, which should not happen while frozen.');
      add({ text: 'Refused: shop tried to pay a supplier 1,000', tx: refusal.hash, refused: true });
      setStage('refused');
    }),
    offer: ({ amount, statement }: Dispute) => run('offer', async () => {
      let id = caseId;
      if (!id) {
        const found = await desk.current!.openOrResume(p.holder, p.token, statement);
        id = found.id;
        setCaseId(id);
        add({ text: 'Shop opened a case, and the contract confirmed the freeze', ...(found.opened && { tx: found.opened.hash }) });
      }
      const signed = await sign(p, id, statement, amount);
      setOffer(signed);
      add({ text: `Shop signed an offer to have ${formatAmount(amount)} held, and free the rest` });
      setStage('offered');
    }),
    cheat: (amount: bigint) => run('cheat', async () => {
      const honest = await fresh(p, offer!);
      const { hash } = await tryChangedTerms(desk.current!, p.company, honest, { amount });
      add({ text: `Refused: company tried to hold ${formatAmount(amount)}, but the shop signed for ${formatAmount(honest.terms.amount)}`, tx: hash, refused: true });
    }),
    accept: () => step('accept', 'Company added its signature, which freed the rest', async () => acceptOffer(desk.current!, p.company, await fresh(p, offer!)), 'held'),
    payBill: () => step('pay', 'Shop paid a supplier 1,000', () => pay(chain, p.holder, p.supplier.address, p.asset, BILL), 'held'),
    release: () => step('release', 'A stranger sent the held money back, as anyone may', () => desk.current!.release(p.supplier, offer!.caseId), 'returned'),
    rule: (toClaimant: bigint, reason: string) => step('rule', `Decider paid ${formatAmount(toClaimant)} to the claimant and ${formatAmount(offer!.terms.amount - toClaimant)} back to the shop`, () => desk.current!.rule(p.decider, offer!.caseId, toClaimant, reason), 'ruled'),
    restart: () => { sessionStorage.removeItem(PROGRESS); location.reload(); },
    setUp,
  };
  const releasedAt = offer ? offer.terms.until + CLOCK_SLACK : 0;
  return { stage, people, balance, offer, lines, busy, error, releasedAt, actions };
}
