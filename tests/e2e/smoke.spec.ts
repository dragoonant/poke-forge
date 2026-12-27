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
    // Rule 42: Title screen displays release version number and short release title
    const releaseBadge = page.getByTestId('release-version-badge');
    await expect(releaseBadge).toBeVisible();
    await expect(releaseBadge).toContainText(/v\d+\.\d+\.\d+/);
    await expect(releaseBadge).toContainText('AI Overhaul');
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
    for (let step = 0; step < 14; step++) {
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
      await page.waitForTimeout(300);
    }

    // Wait for Turn 1 (after opening coin flip & Turn 1 banner finish)
    await page.waitForFunction(() => {
      const s = (window as any).__pokeForge?.getStateSummary();
      return s && s.turn >= 1;
    }, { timeout: 15000 });
    await expect(page.getByTestId('turn-start-banner')).toHaveCount(0, { timeout: 10000 });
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
    for (let step = 0; step < 14; step++) {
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
      await page.waitForTimeout(300);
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

  test('Opening screen shows all 4 mode cards and footer without horizontal clipping across tablet, desktop, and mobile', async ({ page }) => {
    // First start a quick duel so Continue Match card is visible on the title screen
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.getByTestId('open-quick-duel').click();
    await page.getByTestId('start-duel-btn').click();
    await expect(page.getByTestId('battle-arena')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('continue-card')).toBeVisible();

    const titleViewports = [
      { name: 'ipad-landscape', width: 1024, height: 768, expectAllAboveFold: true },
      { name: 'tablet-compact', width: 900, height: 675, expectAllAboveFold: true },
      { name: 'desktop-hd', width: 1280, height: 720, expectAllAboveFold: true },
      { name: 'phone-portrait', width: 390, height: 844, expectAllAboveFold: false },
      { name: 'phone-landscape', width: 844, height: 390, expectAllAboveFold: false },
    ];

    for (const vp of titleViewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(80);
      const overflow = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        screenScrollW: document.querySelector('.pf-screen')?.scrollWidth ?? 0,
        screenClientW: document.querySelector('.pf-screen')?.clientWidth ?? 0,
      }));
      expect(overflow.scrollW, `${vp.name} doc horizontal overflow`).toBeLessThanOrEqual(overflow.clientW + 1);
      expect(overflow.screenScrollW, `${vp.name} .pf-screen horizontal overflow`).toBeLessThanOrEqual(overflow.screenClientW + 1);

      const cards = page.locator('.pf-mode-card');
      await expect(cards).toHaveCount(4);
      for (let i = 0; i < 4; i++) {
        const box = await cards.nth(i).boundingBox();
        expect(box, `${vp.name} mode card ${i} box`).not.toBeNull();
        expect(box!.x, `${vp.name} mode card ${i} left`).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, `${vp.name} mode card ${i} right`).toBeLessThanOrEqual(vp.width + 1);
        if (vp.expectAllAboveFold) {
          expect(box!.y + box!.height, `${vp.name} mode card ${i} bottom`).toBeLessThanOrEqual(vp.height + 1);
        }
      }

      if (vp.expectAllAboveFold) {
        const footerBox = await page.locator('.pf-footer-notice').boundingBox();
        expect(footerBox).not.toBeNull();
        expect(footerBox!.y + footerBox!.height, `${vp.name} footer bottom`).toBeLessThanOrEqual(vp.height + 1);
      }

      if (vp.name === 'ipad-landscape' || vp.name === 'phone-portrait') {
        await page.screenshot({ path: `e2e-out/title-${vp.name}.png` });
      }
    }
  });

  test('Drag-to-play from hand, mouse hover zoom, and touch tap-and-hold zoom without stuck overlay', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    await page.getByTestId('open-quick-duel').click();
    await page.getByTestId('start-duel-btn').click();
    await expect(page.getByTestId('battle-arena')).toBeVisible();

    // Complete setup modals (including optional mulligan)
    for (let step = 0; step < 14; step++) {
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
      await page.waitForTimeout(300);
    }

    // Wait for human's Main Phase
    await page.waitForFunction(() => {
      const s = (window as any).__pokeForge?.getStateSummary();
      return s && s.turn >= 1 && s.activeSeat === 0;
    }, { timeout: 20000 });
    await expect(page.getByTestId('pass-turn-btn')).toBeEnabled({ timeout: 10000 });

    // Move mouse to neutral corner
    await page.mouse.move(4, 4);
    await expect(page.getByTestId('card-zoom')).toHaveCount(0);

    const playableCards = page.locator('[data-testid="player-hand"] .pf-hand-card-wrap.playable-card .pf-card');
    const playableCount = await playableCards.count();
    expect(playableCount).toBeGreaterThan(0);

    const firstPlayable = playableCards.first();
    const beforeTap = await page.evaluate(() => (window as any).__pokeForge.getStateSummary());

    // 1) Short touch tap on playable hand card: must NOT play and must NOT zoom!
    await firstPlayable.evaluate(el => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, pointerType: 'touch', pointerId: 11, clientX: cx, clientY: cy }));
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 11, clientX: cx, clientY: cy, isPrimary: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 11, clientX: cx, clientY: cy, isPrimary: true }));
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx, clientY: cy }));
    });
    await page.waitForTimeout(120);
    await expect(page.getByTestId('card-zoom')).toHaveCount(0);
    const afterTap = await page.evaluate(() => (window as any).__pokeForge.getStateSummary());
    expect(afterTap.actionCount).toBe(beforeTap.actionCount);

    // 2) Touch tap-and-hold (~420ms) on a card: zooms while held, disappears immediately on pointerup, does NOT play!
    await firstPlayable.evaluate(el => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 12, clientX: cx, clientY: cy, isPrimary: true }));
    });
    await page.waitForTimeout(450);
    await expect(page.getByTestId('card-zoom')).toBeVisible();
    await page.evaluate(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 12, clientX: 500, clientY: 650, isPrimary: true }));
    });
    await page.waitForTimeout(80);
    await expect(page.getByTestId('card-zoom')).toHaveCount(0);
    const afterHold = await page.evaluate(() => (window as any).__pokeForge.getStateSummary());
    expect(afterHold.actionCount).toBe(beforeTap.actionCount);

    // 3) Mouse hover over Active Pokémon zooms in, mouse leave dismisses
    const myActiveCard = page.locator('.my-active .pf-card').first();
    const activeBox = await myActiveCard.boundingBox();
    expect(activeBox).not.toBeNull();
    await page.mouse.move(activeBox!.x + activeBox!.width / 2, activeBox!.y + activeBox!.height / 2);
    await expect(page.getByTestId('card-zoom')).toBeVisible();
    await page.mouse.move(4, 4);
    await expect(page.getByTestId('card-zoom')).toHaveCount(0);

    // 4) Touch drag playable hand card onto battlefield (or highlighted Pokémon target) DOES play it with zero stuck zoom!
    const cardBox = await firstPlayable.boundingBox();
    const courtBox = await page.getByTestId('battlefield-court').boundingBox();
    expect(cardBox).not.toBeNull();
    expect(courtBox).not.toBeNull();

    const startX = cardBox!.x + cardBox!.width / 2;
    const startY = cardBox!.y + cardBox!.height / 2;

    // Start touch drag and move past 10px threshold to reveal legal targets
    await firstPlayable.evaluate((el, { sx, sy }) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 13, clientX: sx, clientY: sy, isPrimary: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'touch', pointerId: 13, clientX: sx, clientY: sy - 40, isPrimary: true }));
    }, { sx: startX, sy: startY });
    await page.waitForTimeout(80);

    // If a specific Pokémon is highlighted as a legal target (Energy/Tool/Evolution), drop on it; otherwise drop on battlefield court
    const legalTarget = page.locator('.pf-slot.target-legal').first();
    const dropBox = (await legalTarget.count()) > 0 ? await legalTarget.boundingBox() : courtBox;
    const endX = dropBox!.x + dropBox!.width / 2;
    const endY = dropBox!.y + dropBox!.height / 2;

    await page.evaluate(({ ex, ey }) => {
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'touch', pointerId: 13, clientX: ex, clientY: ey, isPrimary: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 13, clientX: ex, clientY: ey, isPrimary: true }));
    }, { ex: endX, ey: endY });
    await page.waitForTimeout(200);

    const afterDrag = await page.evaluate(() => (window as any).__pokeForge.getStateSummary());
    expect(afterDrag.actionCount).toBeGreaterThan(beforeTap.actionCount);
    // Card Spotlight should appear to show the played card & target before resolving
    await expect(page.getByTestId('card-spotlight')).toBeVisible({ timeout: 2500 });
    await page.screenshot({ path: 'e2e-out/card-spotlight-1024.png' });
    // Crucial: CardZoom must NOT remain stuck over the board or over any opened PendingModal!
    await expect(page.getByTestId('card-zoom')).toHaveCount(0);
    // Tap spotlight to advance immediately and verify clean resolved state
    await page.getByTestId('card-spotlight').click().catch(() => {});
    await page.waitForTimeout(250);
    await expect(page.getByTestId('card-zoom')).toHaveCount(0);
    await page.screenshot({ path: 'e2e-out/after-drag-1024.png' });
  });

  test('Battle Arena centers Active Pokémon on playmat ring and scales proportionally from mobile to large ultrawide', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await page.getByTestId('open-quick-duel').click();
    await page.getByTestId('start-duel-btn').click();
    await expect(page.getByTestId('battle-arena')).toBeVisible();

    for (let step = 0; step < 14; step++) {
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
      await page.waitForTimeout(300);
    }

    await page.waitForFunction(() => {
      const s = (window as any).__pokeForge?.getStateSummary();
      return s && s.turn >= 1 && s.activeSeat === 0;
    }, { timeout: 20000 });
    await expect(page.getByTestId('pass-turn-btn')).toBeEnabled({ timeout: 10000 });

    const layoutViewports = [
      { name: 'ultrawide-qhd', width: 3440, height: 1440, minActiveH: 270, minBenchH: 185, minHubW: 320, minPileH: 170, minPrizeH: 88, screenshot: 'e2e-out/battle-3440x1440.png' },
      { name: 'desktop-fhd', width: 1920, height: 1080, minActiveH: 210, minBenchH: 145, minHubW: 280, minPileH: 130, minPrizeH: 66, screenshot: 'e2e-out/battle-1920x1080.png' },
      { name: 'desktop-hd', width: 1280, height: 720, minActiveH: 142, minBenchH: 100, minHubW: 190, minPileH: 85, minPrizeH: 44, screenshot: 'e2e-out/battle-1280.png' },
      { name: 'ipad-landscape', width: 1024, height: 768, minActiveH: 148, minBenchH: 105, minHubW: 170, minPileH: 90, minPrizeH: 46, screenshot: 'e2e-out/battle-1024x768.png' },
      { name: 'iphone-duo', width: 920, height: 700, minActiveH: 140, minBenchH: 98, minHubW: 164, minPileH: 82, minPrizeH: 42, screenshot: 'e2e-out/battle-iphone-duo.png' },
      { name: 'phone-portrait', width: 390, height: 844, minActiveH: 118, minBenchH: 70, minHubW: 58, minPileH: 52, minPrizeH: 28, screenshot: 'e2e-out/battle-phone-portrait.png' },
      { name: 'phone-landscape', width: 844, height: 390, minActiveH: 76, minBenchH: 54, minHubW: 108, minPileH: 48, minPrizeH: 19, screenshot: 'e2e-out/battle-phone-landscape.png' },
    ];

    for (const vp of layoutViewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(120);

      const metrics = await page.evaluate(() => {
        const arena = document.querySelector('[data-testid="battle-arena"]') as HTMLElement;
        const aRect = arena.getBoundingClientRect();
        const oppActive = document.querySelector('[data-testid="opp-active-slot"]')!.getBoundingClientRect();
        const myActive = document.querySelector('[data-testid="my-active-slot"]')!.getBoundingClientRect();
        const oppBench = document.querySelector('.pf-bench-row.opp')!.getBoundingClientRect();
        const myBench = document.querySelector('.pf-bench-row.me')!.getBoundingClientRect();
        const benchSlot = document.querySelector('.pf-bench-row.me .pf-slot')!.getBoundingClientRect();
        const hand = document.querySelector('[data-testid="player-hand"]')!.getBoundingClientRect();
        const leftRail = document.querySelector('.pf-rail-left')!.getBoundingClientRect();
        const rightRail = document.querySelector('.pf-rail-right')!.getBoundingClientRect();
        const centerCourt = document.querySelector('.pf-center-court')!.getBoundingClientRect();
        const turnHub = document.querySelector('.pf-turn-hub')!.getBoundingClientRect();
        const actionsPanel = document.querySelector('[data-testid="turn-actions-panel"]')!.getBoundingClientRect();
        const pileFace = document.querySelector('.pf-pile-3d.deck.me .pf-pile-card-face')!.getBoundingClientRect();
        const prizeSlot = document.querySelector('.pf-prize-zone.me .pf-prize-card-slot')!.getBoundingClientRect();
        const myPrizeZone = document.querySelector('.pf-prize-zone.me')!.getBoundingClientRect();

        return {
          scrollW: document.documentElement.scrollWidth,
          clientW: document.documentElement.clientWidth,
          scrollH: document.documentElement.scrollHeight,
          clientH: document.documentElement.clientHeight,
          arenaW: aRect.width,
          arenaH: aRect.height,
          playmatCx: parseFloat(arena.dataset.playmatCx || 'NaN'),
          playmatCy: parseFloat(arena.dataset.playmatCy || 'NaN'),
          oppActive,
          myActive,
          oppBench,
          myBench,
          benchSlot,
          hand,
          leftRail,
          rightRail,
          centerCourt,
          turnHub,
          actionsPanel,
          pileFace,
          prizeSlot,
          myPrizeZone,
        };
      });

      // Zero viewport scrollbars
      expect(metrics.scrollW, `${vp.name} horizontal overflow`).toBeLessThanOrEqual(metrics.clientW + 1);
      expect(metrics.scrollH, `${vp.name} vertical overflow`).toBeLessThanOrEqual(metrics.clientH + 1);

      // Symmetric rails -> Active Pokémon centered horizontally AND aligned vertically on playmat ring
      expect(Math.abs(metrics.leftRail.width - metrics.rightRail.width), `${vp.name} rail symmetry`).toBeLessThanOrEqual(2);
      const oppCx = metrics.oppActive.left + metrics.oppActive.width / 2;
      const myCx = metrics.myActive.left + metrics.myActive.width / 2;
      const clashCx = (oppCx + myCx) / 2;
      const clashCy = (metrics.oppActive.top + metrics.oppActive.bottom + metrics.myActive.top + metrics.myActive.bottom) / 4;

      expect(Math.abs(oppCx - myCx), `${vp.name} opp vs my active X alignment`).toBeLessThanOrEqual(2);
      expect(Math.abs(clashCx - metrics.arenaW / 2), `${vp.name} active clash horizontal viewport center`).toBeLessThanOrEqual(2);
      expect(Math.abs(clashCx - metrics.playmatCx), `${vp.name} playmat ring X matches active clash`).toBeLessThanOrEqual(2);
      expect(Math.abs(clashCy - metrics.playmatCy), `${vp.name} playmat ring Y matches active clash`).toBeLessThanOrEqual(2);

      // Zero overlaps between adjacent zones
      expect(metrics.oppBench.bottom, `${vp.name} opp bench above opp active`).toBeLessThanOrEqual(metrics.oppActive.top + 1);
      expect(metrics.oppActive.bottom, `${vp.name} opp active above my active`).toBeLessThanOrEqual(metrics.myActive.top + 1);
      expect(metrics.myActive.bottom, `${vp.name} my active above my bench`).toBeLessThanOrEqual(metrics.myBench.top + 1);
      expect(metrics.myBench.bottom, `${vp.name} my bench above hand`).toBeLessThanOrEqual(metrics.hand.top + 8);
      expect(metrics.leftRail.right, `${vp.name} left rail clear of court`).toBeLessThanOrEqual(metrics.centerCourt.left + 1);
      expect(metrics.centerCourt.right, `${vp.name} court clear of right rail`).toBeLessThanOrEqual(metrics.rightRail.left + 1);
      expect(metrics.myPrizeZone.bottom, `${vp.name} prize zone inside left rail`).toBeLessThanOrEqual(metrics.leftRail.bottom + 2);

      // Visual hierarchy: Active Pokémon strictly larger than Bench, and zones scale up on large screens
      expect(metrics.myActive.height, `${vp.name} active > bench height`).toBeGreaterThanOrEqual(metrics.benchSlot.height * 1.25);
      expect(metrics.myActive.height, `${vp.name} min active height`).toBeGreaterThanOrEqual(vp.minActiveH);
      expect(metrics.benchSlot.height, `${vp.name} min bench height`).toBeGreaterThanOrEqual(vp.minBenchH);
      expect(metrics.turnHub.width, `${vp.name} min turn hub width`).toBeGreaterThanOrEqual(vp.minHubW);
      expect(metrics.actionsPanel.height, `${vp.name} turn actions visible`).toBeGreaterThan(10);
      expect(metrics.pileFace.height, `${vp.name} min pile height`).toBeGreaterThanOrEqual(vp.minPileH);
      expect(metrics.prizeSlot.height, `${vp.name} min prize height`).toBeGreaterThanOrEqual(vp.minPrizeH);

      await page.screenshot({ path: vp.screenshot });
    }

    // Verify turn-start banner clearly announces OPPONENT'S TURN and then YOUR TURN after CPU finishes
    await page.setViewportSize({ width: 920, height: 700 });
    await page.waitForTimeout(100);
    await expect(page.getByTestId('pass-turn-btn')).toBeEnabled();
    await page.getByTestId('pass-turn-btn').click();
    await expect(page.getByTestId('turn-start-banner')).toContainText("OPPONENT'S TURN");
    await expect(page.getByTestId('battle-arena')).toHaveClass(/turn-opp/);

    // Wait for CPU to finish its turn and announce YOUR TURN (switch to 2x speed so CPU showcase stays crisp inside test budget)
    const speedBtn = page.getByRole('button', { name: '1×' });
    if (await speedBtn.isVisible().catch(() => false)) {
      await speedBtn.click();
    }
    await expect(page.getByTestId('turn-start-banner')).toContainText('YOUR TURN', { timeout: 30000 });
    await page.screenshot({ path: 'e2e-out/turn-start-banner.png' });
    await expect(page.getByTestId('battle-arena')).toHaveClass(/turn-me/);
  });
});
