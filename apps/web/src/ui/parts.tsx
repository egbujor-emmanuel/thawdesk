import { useEffect, useState, type ReactNode } from 'react';
import type { Trouble } from './useTask.ts';

const EXPLORER = 'https://stellar.expert/explorer';

export function TxLink({ hash, children }: { hash: string; children: ReactNode }) {
  return <a href={`${EXPLORER}/testnet/tx/${hash}`} target="_blank" rel="noreferrer">{children}</a>;
}

export function AccountLink({ address, network = 'testnet', children }: { address: string; network?: 'testnet' | 'public'; children?: ReactNode }) {
  const kind = address.startsWith('C') ? 'contract' : 'account';
  return <a href={`${EXPLORER}/${network}/${kind}/${address}`} target="_blank" rel="noreferrer">{children ?? short(address)}</a>;
}

export const short = (address: string) => `${address.slice(0, 5)}…${address.slice(-5)}`;

export function Problem({ children }: { children: string | Trouble | null }) {
  const { message, tx } = typeof children === 'string' ? { message: children, tx: null } : children ?? { message: null, tx: null };
  return <div role="alert">{message && <p className="problem">{message} {tx && <TxLink hash={tx}>See the refused transaction</TxLink>}</p>}</div>;
}

/** A page that could not load, with a way to try again. */
export function Failed({ title, children }: { title: string; children: string }) {
  return (
    <main>
      <h1>{title}</h1>
      <Problem>{children}</Problem>
      <button className="plain" onClick={() => location.reload()}>Try again</button>
    </main>
  );
}

export function When({ at }: { at: number }) {
  const date = new Date(at * 1000);
  return <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time>;
}

export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function CopyButton({ text, children }: { text: string; children: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return <button type="button" className="plain" onClick={copy}>{copied ? 'Copied' : children}</button>;
}
