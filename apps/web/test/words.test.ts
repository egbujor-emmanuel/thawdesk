import { DAY, type Case, type Deal, type ListedCase, type Role } from '@thawdesk/client';
import { describe, expect, test } from 'vitest';
import { answered, blockOf, headline, nextStep, type FullCase } from '../src/pages/words.ts';

const units = (n: number) => BigInt(n) * 10_000_000n;
const OPENED = 1_800_000_000;
const record: Case = {
  id: 'ab'.repeat(32), token: 'T', holder: 'H', status: 'Open', outcome: 'Pending', statement: '', frozenBalance: units(80_000), openedAt: OPENED, answeredAt: null, settledAt: null, closedAt: null,
};
const deal: Deal = {
  terms: { amount: units(50), until: OPENED + 30 * DAY, latest: OPENED + 60 * DAY, claimant: 'C', decider: 'D' }, vault: 'V', held: units(50), appealedAt: null, appealUsed: false, refrozenAt: null, awarded: 0n,
};
const full = (change: Partial<Case>, rest: Partial<FullCase> = {}): FullCase => ({
  record: { ...record, ...change }, deal: null, code: 'USD', company: { address: 'I', freezeSwitch: null }, timed: null, unanswered: false, frozenNow: true, ...rest,
});

describe('what a case page says', () => {
  test('a freeze that ended without a note is not called silence', () => {
    const late = full({}, { unanswered: true, frozenNow: false });
    expect(headline(late)).toMatch(/no longer frozen/);
    expect(headline(late)).not.toMatch(/did not answer/);
    expect(headline(full({}, { unanswered: true }))).toMatch(/did not answer within 7 days/);
  });
  test('a lift noted late says only when it was put on record', () => {
    const lifted = (unanswered: boolean) => answered(full({ status: 'Closed', outcome: 'Lifted' }, { unanswered, frozenNow: false }));
    expect(lifted(false)).toBe('By unfreezing the account');
    expect(lifted(true)).toMatch(/put on record after more than 7 days/);
    expect(lifted(true)).not.toMatch(/silence/);
  });
  test('accepting late keeps the silence on show', () => {
    expect(answered(full({ status: 'Held' }, { deal, unanswered: true }))).toBe('By accepting the offer, after more than 7 days of silence');
    expect(answered(full({ answeredAt: OPENED }))).toBeNull();
  });
  test('a ruling is told in both directions', () => {
    const ruled = full({ status: 'Closed', outcome: 'Ruled' }, { deal: { ...deal, awarded: units(20) }, frozenNow: false });
    expect(headline(ruled)).toBe('The decider gave 20 USD to the claimant and sent the other 30 back.');
    expect(blockOf(ruled)).toMatchObject({ amount: '79,980 USD freed', ice: 'none' });
  });
});

describe('the ice', () => {
  test('only the disputed part stays frozen under a deal', () => {
    expect(blockOf(full({ status: 'Held' }, { deal, frozenNow: false }))).toEqual({ amount: '79,950 USD freed', disputedShare: 50 / 80_000, ice: 'disputed' });
  });
  test('withdrawing a case does not thaw anything', () => {
    expect(blockOf(full({ status: 'Closed', outcome: 'Withdrawn' }))).toMatchObject({ amount: '80,000 USD', ice: 'all' });
  });
});

describe('who has to act next', () => {
  const listed = (change: Partial<Case>, roles: Role[], rest: Partial<ListedCase> = {}): ListedCase => ({ record: { ...record, ...change }, deal: null, code: 'USD', issuer: 'I', unanswered: false, roles, ...rest });
  const day = (n: number) => OPENED + n * DAY;
  test('an open case waits for the company, and not for an account that gave the token away', () => {
    expect(nextStep(listed({}, ['company']), day(1))).toEqual({ yours: true, text: 'Waiting for your answer until', by: day(7) });
    expect(nextStep(listed({}, ['issuer']), day(1)).yours).toBe(false);
  });
  test('a hold waits for the decider, then for anyone', () => {
    expect(nextStep(listed({ status: 'Held' }, ['decider'], { deal }), day(1))).toMatchObject({ yours: true, by: deal.terms.until });
    expect(nextStep(listed({ status: 'Held' }, ['holder'], { deal }), day(31))).toMatchObject({ yours: true, text: expect.stringMatching(/Anyone can send/) });
  });
  test('an appeal has 7 days', () => {
    const appealed = listed({ status: 'Held' }, ['decider'], { deal: { ...deal, appealedAt: day(2) } });
    expect(nextStep(appealed, day(3))).toMatchObject({ yours: true, by: day(9) });
    expect(nextStep(appealed, day(10)).text).toMatch(/ignored/);
  });
  test('nothing waits once it is closed', () => expect(nextStep(listed({ status: 'Closed' }, ['company', 'holder']), day(1))).toEqual({ yours: false, text: 'Closed' }));
});
