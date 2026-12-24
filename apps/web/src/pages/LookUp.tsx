import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { MAINNET, TESTNET, assetTotals, formatAmount, lookUp, readAddress, type AccountReport, type AssetTotals, type Holding, type Network } from '@thawdesk/client';
import { IceBlock } from '../ice/IceBlock.tsx';
import type { BlockState } from '../ice/scene.ts';
import { AccountLink, Problem } from '../ui/parts.tsx';
import { Link, go, useSearch, useTitle } from '../ui/router.tsx';
import { useTask } from '../ui/useTask.ts';

const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

/** The block has room for cents. The exact figure is in the text below it. */
const toCents = (units: bigint) => formatAmount(units - (units % 100_000n));

interface Found { readonly network: Network; readonly report: AccountReport }

/** Null for text that is not an address, so a mistyped secret never reaches the address bar. */
function queryFor(network: Network, text: string): string | null {
  try {
    return `?address=${readAddress(text)}${network === TESTNET ? '&network=test' : ''}`;
  } catch {
    return null;
  }
}

function holdingSentence(h: Holding): string {
  if (h.state === 'frozen') return 'Frozen by its company. None of it can be sent.';
  if (h.freezing === 'on' && h.canBeTakenBack) return 'Free now. Its company can freeze it or take it back.';
  if (h.freezing === 'on') return 'Free now. Its company can freeze all of it, but cannot take it back.';
  if (h.freezing === 'off') return 'Free. Its company cannot freeze it today, but could switch that on.';
  return 'Free, and nobody can ever freeze it.';
}

function blockFor(found: Found | null, picked: Holding | null, totals: AssetTotals | null): { state: BlockState; words: string } {
  if (picked) {
    const amount = `${formatAmount(picked.balance)} ${picked.code}`;
    return { state: { amount, disputedShare: 0, ice: picked.state === 'frozen' ? 'all' : 'none' }, words: `${amount}. ${holdingSentence(picked)}` };
  }
  if (found) {
    const amount = `${formatAmount(found.report.lumens)} XLM`;
    return { state: { amount, disputedShare: 0, ice: 'none' }, words: `${amount}. XLM has no company behind it, so nobody can freeze it.` };
  }
  if (totals) {
    const amount = `${toCents(totals.restrictedBalance)} USDC`;
    return { state: { amount, disputedShare: 0, ice: totals.restrictedAccounts > 0 ? 'all' : 'none' }, words: `${formatAmount(totals.restrictedBalance)} USDC is restricted on Stellar right now.` };
  }
  return { state: { amount: '', disputedShare: 0, ice: 'all' }, words: 'Reading the live network.' };
}

export function LookUp() {
  useTitle('Who can freeze your money?');
  const [totals, setTotals] = useState<AssetTotals | null>(null);
  const [totalsFailed, setTotalsFailed] = useState(false);
  const query = useSearch();
  const [text, setText] = useState('');
  const [network, setNetwork] = useState<Network>(MAINNET);
  const [found, setFound] = useState<Found | null>(null);
  const [picked, setPicked] = useState<Holding | null>(null);
  const { busy, error, run } = useTask();

  useEffect(() => {
    assetTotals(MAINNET, 'USDC', USDC_ISSUER).then(setTotals, () => setTotalsFailed(true));
  }, []);

  /** Old results must never sit beside a new address or a failed search. */
  const clear = useCallback(() => { setFound(null); setPicked(null); }, []);
  const newest = useRef(0);
  const look = useCallback((where: Network, address: string) => run('look', async () => {
    const mine = ++newest.current;
    clear();
    const report = await lookUp(where, address);
    if (mine !== newest.current) return;
    setFound({ network: where, report });
    setPicked(report.holdings[0] ?? null);
  }), [clear, run]);

  // The address bar holds the search, so it can be shared, and Back undoes it.
  useEffect(() => {
    const asked = new URLSearchParams(query);
    const address = asked.get('address');
    newest.current += 1;
    if (!address) return clear();
    const where = asked.get('network') === 'test' ? TESTNET : MAINNET;
    setText(address);
    setNetwork(where);
    look(where, address);
  }, [clear, look, query]);

  const search = (e: FormEvent) => {
    e.preventDefault();
    const wanted = queryFor(network, text);
    // The same search again, or one that will explain what is wrong with the address.
    if (!wanted || wanted === query) look(network, text);
    else go(`/${wanted}`, { stay: true });
  };
  const { state, words } = useMemo(() => blockFor(found, picked, totals), [found, picked, totals]);

  return (
    <main>
      <IceBlock state={state} description={words} />
      <div className="split">
        <div>
          <div aria-live="polite" className="words">
            {found ? <h1>{words}</h1> : <Intro totals={totals} failed={totalsFailed} />}
          </div>
          <form onSubmit={search} className="lookup">
            <label htmlFor="address">See who can freeze your money</label>
            <div className="field">
              <input id="address" value={text} onChange={(e) => setText(e.target.value)} placeholder="Stellar address, starting with G" autoComplete="off" spellCheck={false} aria-describedby="address-help" required />
              <button disabled={busy !== null}>{busy ? 'Looking up' : 'Look up'}</button>
            </div>
            <div className="under" id="address-help">
              <span>Only the public address. Nothing to connect or sign.</span>
              <label className="check"><input type="checkbox" checked={network === TESTNET} onChange={(e) => { clear(); setNetwork(e.target.checked ? TESTNET : MAINNET); }} />Use the test network</label>
            </div>
            <Problem>{error}</Problem>
          </form>
        </div>
        <section>
          <h2>Watch a freeze come undone</h2>
          <p>Freeze a test shop, dispute any amount you like, and see the rest go free. It runs on Stellar's public test network and takes about two minutes. No wallet needed.</p>
          <Link to="/try" className="button">Try it with test money</Link>
        </section>
      </div>
      {found && <Holdings found={found} picked={picked} onPick={setPicked} />}
    </main>
  );
}

function Intro({ totals, failed }: { totals: AssetTotals | null; failed: boolean }) {
  return (
    <>
      <h1>Free a frozen balance, except the part in dispute</h1>
      <p>A token company can only freeze everything you hold of its token, even when one small payment is in question. With Thawdesk, you both sign once, only the disputed amount is held, and the rest is yours to spend. It works with tokens that already exist on Stellar, and the company keeps its freeze switch. <Link to="/try">Try it with test money</Link>, or look up a real address below.</p>
      {totals && (
        <p className="note">The block shows live data: {formatAmount(totals.restrictedBalance)} USDC is restricted on Stellar right now, in {totals.restrictedAccounts.toLocaleString('en-US')} of {totals.accounts.toLocaleString('en-US')} accounts that can hold it. Stellar keeps no record of the reason.</p>
      )}
      {!totals && !failed && (
        <p className="note">The block will show live data: how much USDC is restricted on Stellar right now, and in how many of the accounts that can hold it. Reading it from the network. Stellar keeps no record of the reason.</p>
      )}
      {failed && <p>The live total could not be read just now. Looking up an address may still work.</p>}
    </>
  );
}

function Holdings({ found, picked, onPick }: { found: Found; picked: Holding | null; onPick: (h: Holding) => void }) {
  const { report, network } = found;
  if (report.holdings.length === 0) return <p>This account holds no tokens besides XLM.</p>;
  const canFreeze = report.holdings.filter((h) => h.freezing === 'on').length;
  return (
    <section>
      <h2>{canFreeze} of {report.holdings.length} {report.holdings.length === 1 ? 'token' : 'tokens'} here can be frozen today</h2>
      {report.notShown > 0 && <p className="note">These are the {report.holdings.length} largest balances. {report.notShown} smaller ones are not shown.</p>}
      <ul className="rows">
        {report.holdings.map((h) => (
          <li key={`${h.code}${h.issuer}`}>
            <button type="button" className="row" aria-pressed={h === picked} onClick={() => onPick(h)}>
              <strong>{formatAmount(h.balance)} {h.code}</strong>
              <span>{holdingSentence(h)}</span>
            </button>
          </li>
        ))}
      </ul>
      {picked && (
        <p className="note">
          The company behind {picked.code} is <AccountLink address={picked.issuer} network={network === MAINNET ? 'public' : 'testnet'} />.
          {picked.domain && ` It gives its website as ${picked.domain}. Stellar does not check that, so compare the address with the one published there.`}
        </p>
      )}
      {picked?.state === 'frozen' && (network === TESTNET
        ? <Link to={`/open?code=${picked.code}&company=${picked.issuer}`} className="button">Open a case</Link>
        : <p>Thawdesk runs on the test network only for now, so a case cannot be opened for this balance yet.</p>)}
    </section>
  );
}
