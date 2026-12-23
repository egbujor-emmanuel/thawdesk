import { useCallback, useState } from 'react';
import { DeskError } from '@thawdesk/client';

export function messageOf(error: unknown): string {
  if (error instanceof DeskError) return error.message;
  console.error(error);
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

/** Runs one action at a time and keeps its error on screen. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, error, run };
}
