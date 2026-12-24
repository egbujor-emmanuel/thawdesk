import { useState, type FormEvent } from 'react';
import { DeskError, formatAmount, parseAmount } from '@thawdesk/client';
import { messageOf } from './useTask.ts';
import { Problem } from './parts.tsx';

export interface Dispute { readonly amount: bigint; readonly statement: string }

interface Props { balance: bigint; busy: boolean; label: string; onSubmit: (d: Dispute) => void }

/** Asks what is in dispute. Refuses more than the frozen balance. */
export function DealForm({ balance, busy, label, onSubmit }: Props) {
  const [amount, setAmount] = useState('50');
  const [statement, setStatement] = useState('One order is in dispute. The rest is not.');
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    try {
      const units = parseAmount(amount);
      if (units <= 0n || units > balance) throw new DeskError(`Enter an amount between 0 and ${formatAmount(balance)}.`);
      setError(null);
      onSubmit({ amount: units, statement: statement.trim() });
    } catch (caught) {
      setError(messageOf(caught));
    }
  };
  return (
    <form onSubmit={submit} className="stack">
      <label>Amount in dispute<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
      <label>What happened<textarea rows={2} maxLength={500} value={statement} onChange={(e) => setStatement(e.target.value)} required /></label>
      <button disabled={busy}>{label}</button>
      <Problem>{error}</Problem>
    </form>
  );
}
