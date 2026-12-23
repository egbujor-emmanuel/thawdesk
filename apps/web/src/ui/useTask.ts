import { useCallback, useState } from 'react';
import { DeskError, RefusedOnChain } from '@thawdesk/client';

export function messageOf(error: unknown): string {
  if (error instanceof DeskError) return error.message;
  console.error(error);
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

export interface Trouble {
  readonly message: string;
  /** Set when the network ran the transaction and refused it. */
  readonly tx: string | null;
}

/** Runs one action at a time and keeps its error on screen. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<Trouble | null>(null);
  const run = useCallback(async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError({ message: messageOf(caught), tx: caught instanceof RefusedOnChain ? caught.hash : null });
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, error, run };
}
