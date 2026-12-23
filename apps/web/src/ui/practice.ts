import { PARTS, peopleFrom, type Chain, type Part, type RehearsalKeys, type Signer } from '@thawdesk/client';

/** Test people made on the Try it page, kept in this browser so other pages can act as them. */
const STORE = 'thawdesk:test-people';
const MOST_KEPT = 5;

export interface PracticePerson { readonly part: Part; readonly name: string; readonly signer: Signer }

const NAMES: Record<Part, string> = {
  company: 'test company', holder: 'test shop', supplier: 'test supplier', claimant: 'test claimant', decider: 'test decider',
};

const isKeys = (value: unknown): value is RehearsalKeys =>
  typeof value === 'object' && value !== null && PARTS.every((part) => typeof (value as Record<string, unknown>)[part] === 'string');

function kept(): readonly RehearsalKeys[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isKeys) : [];
  } catch {
    // Storage is blocked or damaged. The visitor can still use a wallet.
    return [];
  }
}

export function keepPeople(keys: RehearsalKeys) {
  try {
    localStorage.setItem(STORE, JSON.stringify([keys, ...kept()].slice(0, MOST_KEPT)));
  } catch {
    // Without storage the Try it page still works. Only the other pages lose this shortcut.
  }
}

function signersOf(chain: Chain, keys: RehearsalKeys): readonly PracticePerson[] {
  const people = peopleFrom(chain, keys);
  return PARTS.map((part) => ({ part, name: NAMES[part], signer: people[part] }));
}

/** Everyone from the visitor's latest try. */
export const latestPeople = (chain: Chain): readonly PracticePerson[] => kept().slice(0, 1).flatMap((keys) => signersOf(chain, keys));

/** Any test person of the visitor's whose address is in the list. */
export const peopleAt = (chain: Chain, addresses: readonly string[]): readonly PracticePerson[] =>
  kept().flatMap((keys) => signersOf(chain, keys)).filter(({ signer }) => addresses.includes(signer.address));
