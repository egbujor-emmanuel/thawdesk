import { expect, test, type Page } from '@playwright/test';

/** A dispute of 50 taken as far as the shop's signed offer. */
async function signedOffer(page: Page, amount = '50') {
  await page.goto('/try');
  await page.getByRole('button', { name: 'Freeze the shop' }).click({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Pay a supplier 1,000' }).click();
  await page.getByLabel('Amount in dispute').fill(amount);
  await page.getByRole('button', { name: 'Sign the offer as the shop' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The shop has signed its offer. Now you are the company.');
}

test('a cheat is refused on the public record, then the decider splits the money', async ({ page }) => {
  await signedOffer(page);
  await page.getByLabel('Change what the shop signed to').fill('5,000');
  await page.getByRole('button', { name: 'Send the changed deal' }).click();
  await expect(page.getByRole('link', { name: 'Refused: company tried to hold 5,000, but the shop signed for 50' })).toHaveAttribute('href', /\/testnet\/tx\/[0-9a-f]{64}$/);

  await page.getByRole('button', { name: 'Accept as the company' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('50 is held. The shop can spend the other 79,950.');
  await page.getByText('You are the decider, and you split it').click();
  await page.getByLabel('Pay the claimant').fill('20');
  await page.getByLabel('Why this split').fill('Half the order arrived.');
  await page.getByRole('button', { name: 'Rule on the dispute' }).click();
  await expect(page.getByRole('link', { name: 'Decider paid 20 to the claimant and 30 back to the shop' })).toBeVisible();

  await page.getByRole('link', { name: 'Read the public record' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The decider gave 20 TESTUSD to the claimant and sent the other 30 back.');
});

test('the company accepts from the link, and the time limit sends the money back', async ({ page, context }) => {
  await signedOffer(page, '100');
  const [company] = await Promise.all([context.waitForEvent('page'), page.getByRole('link', { name: 'Open the offer link' }).click()]);
  await company.getByRole('button', { name: 'Accept as your test company' }).click();
  await expect(company.getByRole('heading', { level: 1 })).toHaveText('Done. 100 TESTUSD is held and 79,900 TESTUSD is free.');

  await page.bringToFront();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('100 is held. The shop can spend the other 79,900.');
  await expect(page.getByRole('link', { name: 'Company accepted the offer on another page' })).toHaveAttribute('href', /\/testnet\/tx\/[0-9a-f]{64}$/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('100 is held. The shop can spend the other 79,900.');
  await page.getByRole('button', { name: 'Send the held money back' }).click({ timeout: 180_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The held money went back to the shop.');
});

test('each side finds the case, and the decider rules from the case page', async ({ page }) => {
  await signedOffer(page);
  await page.getByRole('button', { name: 'Accept as the company' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^50 is held/);

  await page.goto('/cases');
  await page.getByRole('button', { name: 'your test decider' }).click();
  await expect(page.getByRole('heading', { name: 'One case is waiting for you' })).toBeVisible();
  await page.getByRole('link', { name: /TESTUSD/ }).click();
  await page.getByRole('button', { name: 'Act as your test decider' }).click();
  await page.getByLabel('Pay the claimant').fill('49,99');
  await expect(page.getByRole('button', { name: 'Rule on the dispute' })).toBeDisabled();
  await page.getByLabel('Pay the claimant').fill('49.99');
  await expect(page.getByText('The holder gets the other 0.01.')).toBeVisible();
  await page.getByLabel('Why this split').fill('The goods never arrived.');
  await page.getByRole('button', { name: 'Rule on the dispute' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The decider gave 49.99 TESTUSD to the claimant and sent the other 0.01 back.');
});

test('looking up an address reads the live network and never shows stale results', async ({ page }) => {
  await page.goto('/');
  const address = page.getByLabel('See who can freeze your money');
  await address.fill('ga5zsejyb37jrc5avcia5mop4rhtm335x2kgx3ihojapp5re34k4kzvn');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/XLM|Free/);
  await address.fill('not an address');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('alert')).toHaveText(/not a Stellar address/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Free a frozen balance, except the part in dispute');
});

test('a look-up has its own address, which can be shared and undone with Back', async ({ page }) => {
  const issuer = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
  const heading = page.getByRole('heading', { level: 1 });
  await page.goto('/');
  await page.getByLabel('See who can freeze your money').fill(issuer);
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page).toHaveURL(`/?address=${issuer}`);
  await expect(heading).toHaveText(/XLM|Free/);
  await page.reload();
  await expect(heading).toHaveText(/XLM|Free/);
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expect(heading).toHaveText('Free a frozen balance, except the part in dispute');
});
