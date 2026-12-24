import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { name: 'desktop-hd', width: 1280, height: 720 },
  { name: 'desktop-fhd', width: 1920, height: 1080 },
  { name: 'ultrawide', width: 2560, height: 1080 },
  { name: 'phone-portrait', width: 390, height: 844 },
  { name: 'phone-landscape', width: 844, height: 390 },
];

test.describe('Poke Forge Real-Browser Gates (Rules 8, 22, 24, 28-34)', () => {
  test('Title, Quick Duel, Deck Builder, Cup, and Battle Arena pass with zero console errors & Rule 24/8 checks', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({ path: 'e2e-out/title.png' });

    // Rule 24: body userSelect is none
    const userSel = await page.evaluate(() => getComputedStyle(document.body).userSelect);
    expect(userSel).toBe('none');

    // Rule 8: no native title attributes anywhere
    const nativeTooltips = await page.evaluate(() => document.querySelectorAll('[title], svg title').length);
    expect(nativeTooltips).toBe(0);

    // Navigate Deck Builder
    await page.getByTestId('open-deck-builder').click();
    await expect(page.getByText('Standard Deck Builder')).toBeVisible();
    await page.getByRole('button', { name: 'Back to Title' }).click();

    // Navigate Cup
    await page.getByTestId('open-cup').click();
    await expect(page.getByRole('heading', { name: 'Championship Cup' })).toBeVisible();
    await page.screenshot({ path: 'e2e-out/cup.png' });
    await page.getByRole('button', { name: 'Back to Title' }).click();

    // Start Quick Duel
    await page.getByTestId('open-quick-duel').click();
    await page.screenshot({ path: 'e2e-out/deck-picker.png' });
    await page.getByTestId('start-duel-btn').click();
    await expect(page.getByTestId('battle-arena')).toBeVisible();

    // Complete setup (Active, Bench, and optional Mulligan draw)
    for (let step = 0; step < 6; step++) {
      const s = await page.evaluate(() => (window as any).__pokeForge?.getStateSummary());
      if (s && s.turn >= 1) break;
      const modal = page.getByTestId('pending-modal');
      if (await modal.isVisible().catch(() => false)) {
        const gridItem = modal.locator('.pf-grid-item').first();
        const confirmBtn = page.getByTestId('pending-confirm-btn');
        if (await confirmBtn.isVisible().catch(() => false)) {
          if (await confirmBtn.isDisabled()) {
            await gridItem.click();
          }
          await confirmBtn.click();
        } else {
          await modal.locator('.pf-modal-body button').first().click();
        }
      }
      await page.waitForTimeout(250);
    }

    // Wait for Turn 1 (after opening coin flip & 6 Prizes dealt)
    await page.waitForFunction(() => {
      const s = (window as any).__pokeForge?.getStateSummary();
      return s && s.turn >= 1;
    }, { timeout: 15000 });
    await page.waitForTimeout(900); // let coin-flip FX finish cleanly for screenshot
    await expect(page.getByTestId('turn-badge')).toContainText('Turn');
    await page.screenshot({ path: 'e2e-out/battle-1280.png' });

    // Open Draw Pile viewer & Log Drawer (Rule 30 & 33)
    await page.getByTestId('my-deck-pile').click();
    await expect(page.getByText('Sorted alphabetically')).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    await page.getByTestId('log-drawer-btn').click();
    await expect(page.getByTestId('log-drawer')).toBeVisible();
    await page.getByRole('button', { name: 'Close (L)' }).click();

    // Rule 28: Check zero scrollbars on battle arena across all target viewports!
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const overflow = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        scrollH: document.documentElement.scrollHeight,
        clientH: document.documentElement.clientHeight,
      }));
      expect(overflow.scrollW, `${vp.name} horizontal overflow`).toBeLessThanOrEqual(overflow.clientW + 1);
      expect(overflow.scrollH, `${vp.name} vertical overflow`).toBeLessThanOrEqual(overflow.clientH + 1);
      if (vp.name === 'phone-portrait' || vp.name === 'phone-landscape') {
        await page.screenshot({ path: `e2e-out/battle-${vp.name}.png` });
      }
    }

    // Rule 24: Triple-click on HUD text leaves selection empty at phone size
    await page.getByTestId('turn-badge').click({ clickCount: 3 });
    const selText = await page.evaluate(() => window.getSelection()?.toString() || '');
    expect(selText).toBe('');

    expect(errors).toEqual([]);
  });

  test('Rule 22: Autosave survives reload with exact state + corrupt save shows clear error', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.getByTestId('open-quick-duel').click();
    await page.getByTestId('start-duel-btn').click();

    // Finish setup (Active, Bench, and optional Mulligan draw)
    for (let step = 0; step < 5; step++) {
      const s = await page.evaluate(() => (window as any).__pokeForge?.getStateSummary());
      if (s && s.turn >= 1) break;
      const modal = page.getByTestId('pending-modal');
      if (await modal.isVisible().catch(() => false)) {
        const gridItem = modal.locator('.pf-grid-item').first();
        const confirmBtn = page.getByTestId('pending-confirm-btn');
        if (await confirmBtn.isVisible().catch(() => false)) {
          if (await confirmBtn.isDisabled()) {
            await gridItem.click();
          }
          await confirmBtn.click();
        } else {
          // Mulligan draw or option button
          await modal.locator('.pf-modal-body button').first().click();
        }
      }
      await page.waitForTimeout(250);
    }
    // Wait until turn >= 1 and human's turn
    await page.waitForFunction(() => {
      const s = (window as any).__pokeForge?.getStateSummary();
      return s && s.turn >= 1 && s.activeSeat === 0;
    }, { timeout: 20000 });

    const before = await page.evaluate(() => (window as any).__pokeForge.getStateSummary());

    // Reload browser and click Continue
    await page.reload();
    await expect(page.getByTestId('continue-card')).toBeVisible();
    await page.getByTestId('continue-btn').click();
    await expect(page.getByTestId('battle-arena')).toBeVisible();

    const after = await page.evaluate(() => (window as any).__pokeForge.getStateSummary());
    expect(after.turn).toBe(before.turn);
    expect(after.logLength).toBe(before.logLength);
    expect(after.actionCount).toBe(before.actionCount);
    expect(after.handCount).toBe(before.handCount);

    // Corrupt save test
    await page.evaluate(() => localStorage.setItem('pf-save', '{bad json'));
    await page.reload();
    await expect(page.getByTestId('corrupt-save-notice')).toBeVisible();
  });

  test('Auto-play (?auto&fast) sweeps all 14 Standard decks through the live screen with 0 errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    // 7 pairings cover all 14 decks (0v1 .. 12v13)
    for (let pair = 0; pair < 7; pair++) {
      await page.goto(`/?auto&fast&d0=${pair * 2}&d1=${pair * 2 + 1}`);
      await expect(page.getByTestId('battle-arena')).toBeVisible();
      await page.waitForFunction(
        () => {
          const s = (window as any).__pokeForge?.getStateSummary();
          return s && (s.winner !== null || s.turn >= 4);
        },
        { timeout: 30000 }
      );
    }
    expect(errors).toEqual([]);
  });
});
