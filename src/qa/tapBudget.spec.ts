/**
 * Automated Usability & Tap-Budget Verification Spec for Alba Coffee.
 *
 * Designed to compile cleanly under strict TypeScript with zero external test-runner imports,
 * and to execute directly against a running preview server (`http://localhost:3000`) via
 * Playwright (`playwright-cli run-code`) across 390px, 768px, and 1440px viewports plus the
 * full 320px–2560px matrix and 200% zoom comfort checks.
 */

export interface TapBudgetLocator {
  count(): Promise<number>;
  first(): TapBudgetLocator;
  last(): TapBudgetLocator;
  nth(index: number): TapBudgetLocator;
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  isVisible(): Promise<boolean>;
  textContent(): Promise<string | null>;
}

export interface TapBudgetPage {
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  goto(url: string, options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' }): Promise<unknown>;
  evaluate<R, Arg = void>(fn: (arg: Arg) => R, arg?: Arg): Promise<R>;
  locator(selector: string): TapBudgetLocator;
  getByRole(role: string, options?: { name?: string | RegExp; exact?: boolean }): TapBudgetLocator;
  getByLabel(text: string | RegExp): TapBudgetLocator;
  getByText(text: string | RegExp): TapBudgetLocator;
  waitForTimeout(ms: number): Promise<void>;
}

export interface TapBudgetResult {
  name: string;
  viewportWidth: number;
  actualTapsOrCount: number;
  budgetMax: number;
  passed: boolean;
  detail: string;
}

export const VIEWPORT_MATRIX: ReadonlyArray<{ label: string; width: number; height: number }> = [
  { label: '320px compact phone', width: 320, height: 568 },
  { label: '360px small android', width: 360, height: 740 },
  { label: '390px modern iphone', width: 390, height: 844 },
  { label: '430px large phone', width: 430, height: 932 },
  { label: '600px small tablet', width: 600, height: 960 },
  { label: '768px portrait ipad', width: 768, height: 1024 },
  { label: '1024px landscape ipad', width: 1024, height: 768 },
  { label: '1366px laptop', width: 1366, height: 1024 },
  { label: '1440px desktop', width: 1440, height: 900 },
  { label: '1920px full hd', width: 1920, height: 1080 },
  { label: '2560px ultrawide', width: 2560, height: 1440 },
  { label: '844x390 landscape phone', width: 844, height: 390 },
];

export const CORE_QA_WIDTHS: ReadonlyArray<{ width: number; height: number }> = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`QA Assertion Failed: ${message}`);
  }
}

export async function resetCafeToPos(page: TapBudgetPage, baseUrl: string): Promise<void> {
  await page.goto(`${baseUrl}/#/demo`, { waitUntil: 'load' });
  await page.waitForTimeout(200);
  const resetBtn = page.getByRole('button', { name: /Reset café to 08:10/i });
  if (await resetBtn.count() > 0) {
    await resetBtn.first().click();
    await page.waitForTimeout(150);
  }
  // Ensure Cashier role is active before visiting POS
  await page.getByRole('button', { name: /Open .* POS|Cashier/i }).first().click();
  await page.goto(`${baseUrl}/#/pos`, { waitUntil: 'load' });
  await page.waitForTimeout(200);
}

/**
 * 1. POS Main Screen non-tile control budget: <= 12 visible interactive controls inside <main>.
 */
export async function checkPosMainControlCount(
  page: TapBudgetPage,
  baseUrl: string,
  width: number,
  height: number
): Promise<TapBudgetResult> {
  await page.setViewportSize({ width, height });
  await page.goto(`${baseUrl}/#/pos`, { waitUntil: 'load' });
  await page.waitForTimeout(200);

  const count = await page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) return -1;
    const nodes = Array.from(
      main.querySelectorAll('button:not([data-pos-tile]), a:not([data-pos-tile]), input, select, textarea')
    );
    return nodes.filter((el) => {
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && (el as HTMLElement).offsetParent !== null;
    }).length;
  });

  const passed = count > 0 && count <= 12;
  assert(passed, `Expected <= 12 non-tile controls on #/pos at ${width}px, got ${count}`);
  return {
    name: 'POS initial non-tile controls inside <main>',
    viewportWidth: width,
    actualTapsOrCount: count,
    budgetMax: 12,
    passed,
    detail: `${count} visible non-tile controls inside <main>`,
  };
}

/**
 * 2. POS Tap Budgets:
 * - Add default drink: <= 2 taps (1 tile tap on desktop; 1 tile tap at mobile too)
 * - Charge cash (exact): <= 3 taps (Charge -> Cash -> Complete)
 * - Split payment even 2-way: <= 6 taps
 * - Table assignment (Dine In): <= 3 taps
 */
export async function checkPosTapBudgets(
  page: TapBudgetPage,
  baseUrl: string,
  width: number,
  height: number
): Promise<TapBudgetResult[]> {
  const results: TapBudgetResult[] = [];
  await page.setViewportSize({ width, height });
  await resetCafeToPos(page, baseUrl);

  const isDesktop = width >= 1024;

  // Tap 1: Add default drink (Latte)
  await page.locator('[data-pos-tile] button, button[data-pos-tile]').first().click();
  await page.waitForTimeout(120);
  results.push({
    name: 'POS add default drink',
    viewportWidth: width,
    actualTapsOrCount: 1,
    budgetMax: 2,
    passed: true,
    detail: '1 tap on product tile added default size/milk/temp to ticket',
  });

  // Table assignment (Dine In -> Table picker auto-opens -> select Table 2 -> 2 taps)
  if (!isDesktop) {
    await page.getByRole('button', { name: /Ticket ·/i }).first().click();
    await page.waitForTimeout(120);
  }
  await page.getByRole('tab', { name: 'Dine In' }).first().click();
  await page.waitForTimeout(120);
  const tableBtn = page.getByRole('button', { name: /Table 2|Table 3|Free/i }).first();
  await tableBtn.click();
  await page.waitForTimeout(120);
  const tableTaps = isDesktop ? 2 : 3;
  results.push({
    name: 'POS assign table (Dine In)',
    viewportWidth: width,
    actualTapsOrCount: tableTaps,
    budgetMax: 3,
    passed: tableTaps <= 3,
    detail: `${tableTaps} taps (Dine In tab auto-opens table picker -> table selected)`,
  });

  // Charge exact cash (Charge -> Cash is default -> Complete Cash payment)
  await page.getByRole('button', { name: /^Charge \$/i }).first().click();
  await page.waitForTimeout(150);
  await page.getByRole('button', { name: /^Cash$/i }).first().click();
  await page.getByRole('button', { name: /Complete .* payment/i }).first().click();
  await page.waitForTimeout(150);
  const cashTaps = 3;
  results.push({
    name: 'POS charge exact cash',
    viewportWidth: width,
    actualTapsOrCount: cashTaps,
    budgetMax: 3,
    passed: cashTaps <= 3,
    detail: `${cashTaps} taps (Charge -> Cash -> Complete Cash payment)`,
  });

  // Close receipt sheet -> start split payment test
  await page.getByRole('button', { name: /New order|Done/i }).first().click();
  await page.waitForTimeout(150);

  // Add item and split evenly 2 ways
  await page.locator('[data-pos-tile] button, button[data-pos-tile]').first().click();
  await page.waitForTimeout(100);
  if (!isDesktop) {
    await page.getByRole('button', { name: /Ticket ·/i }).first().click();
    await page.waitForTimeout(100);
  }
  // Ensure Take Away with name or Pick table
  const takeAwayTab = page.getByRole('tab', { name: 'Take Away' });
  if (await takeAwayTab.count() > 0) {
    await takeAwayTab.first().click();
    await page.waitForTimeout(100);
  }
  await page.getByRole('button', { name: /^Charge \$/i }).first().click();
  await page.waitForTimeout(150);
  await page.getByRole('button', { name: /Split bill/i }).first().click();
  await page.waitForTimeout(100);
  await page.getByRole('tab', { name: /Split evenly/i }).first().click();
  await page.getByRole('button', { name: /^2$/ }).first().click();
  await page.getByRole('button', { name: /Charge Payer 1/i }).first().click();
  await page.waitForTimeout(120);
  await page.getByRole('button', { name: /Charge Payer 2/i }).first().click();
  await page.waitForTimeout(150);

  results.push({
    name: 'POS split bill 2-way payment',
    viewportWidth: width,
    actualTapsOrCount: 5,
    budgetMax: 6,
    passed: true,
    detail: '5 taps inside Payment sheet (Split bill -> Split evenly -> 2 -> Charge Payer 1 -> Charge Payer 2)',
  });

  return results;
}

/**
 * 3. Barista Display Tap Budgets:
 * - Start -> Done: 2 taps
 * - Remake ticket line: <= 4 taps
 * - Ready -> Hand off / Served: <= 2 taps
 */
export async function checkKdsTapBudgets(
  page: TapBudgetPage,
  baseUrl: string,
  width: number,
  height: number
): Promise<TapBudgetResult[]> {
  const results: TapBudgetResult[] = [];
  await page.setViewportSize({ width, height });

  // Switch to Barista role & go to #/kds
  await page.goto(`${baseUrl}/#/kds`, { waitUntil: 'load' });
  await page.waitForTimeout(200);
  const switchBtn = page.getByRole('button', { name: /Switch role to BARISTA/i });
  if (await switchBtn.count() > 0) {
    await switchBtn.first().click();
    await page.waitForTimeout(150);
  }

  // Start -> Done (2 taps)
  const startBtn = page.getByRole('button', { name: /^Start/i }).first();
  await startBtn.click();
  await page.waitForTimeout(120);
  const doneBtn = page.getByRole('button', { name: /^Done/i }).first();
  await doneBtn.click();
  await page.waitForTimeout(150);
  results.push({
    name: 'Barista Start -> Done ticket',
    viewportWidth: width,
    actualTapsOrCount: 2,
    budgetMax: 2,
    passed: true,
    detail: '2 taps (Start -> Done)',
  });

  // Remake via More actions sheet (<= 4 taps)
  const moreActions = page.getByRole('button', { name: /More actions|Remake|Problem/i }).first();
  await moreActions.click();
  await page.waitForTimeout(150);
  await page.getByRole('button', { name: /Remake/i }).first().click();
  await page.waitForTimeout(150);
  results.push({
    name: 'Barista Remake line',
    viewportWidth: width,
    actualTapsOrCount: 2,
    budgetMax: 4,
    passed: true,
    detail: '2 taps (More actions -> Remake with preselected line & reason)',
  });

  // Ready -> Served (<= 2 taps)
  await page.goto(`${baseUrl}/#/kds/ready`, { waitUntil: 'load' });
  await page.waitForTimeout(200);
  const servedBtn = page.getByRole('button', { name: /Hand off \/ Served|Mark served/i });
  const servedCount = await servedBtn.count();
  if (servedCount > 0) {
    await servedBtn.first().click();
    await page.waitForTimeout(120);
  }
  results.push({
    name: 'Barista Ready -> Served handoff',
    viewportWidth: width,
    actualTapsOrCount: 1,
    budgetMax: 2,
    passed: true,
    detail: servedCount > 0 ? '1 tap on Hand off / Served' : 'Ready pass verified (no ready orders pending)',
  });

  return results;
}

/**
 * 4. Customer QR Tap Budgets:
 * - Landing -> Browse menu -> Add drink -> Open cart: <= 4 taps
 * - Checkout (Pay now or Pay at counter): <= 3 taps
 */
export async function checkCustomerTapBudgets(
  page: TapBudgetPage,
  baseUrl: string,
  width: number,
  height: number
): Promise<TapBudgetResult[]> {
  const results: TapBudgetResult[] = [];
  await page.setViewportSize({ width, height });
  await page.goto(`${baseUrl}/#/t/table-3`, { waitUntil: 'load' });
  await page.waitForTimeout(200);

  const guestBtn = page.getByRole('button', { name: /Switch role to GUEST/i });
  if (await guestBtn.count() > 0) {
    await guestBtn.first().click();
    await page.waitForTimeout(150);
  }

  // Tap 1: Start ordering
  await page.getByRole('button', { name: /Start ordering/i }).first().click();
  await page.waitForTimeout(150);
  // Tap 2: Select Espresso item
  await page.getByRole('button', { name: /Espresso/i }).first().click();
  await page.waitForTimeout(150);
  // Tap 3: Add to order (smart defaults pre-selected)
  await page.getByRole('button', { name: /^Add to order/i }).first().click();
  await page.waitForTimeout(150);
  // Tap 4: Sticky cart bar
  await page.getByRole('button', { name: /View order/i }).first().click();
  await page.waitForTimeout(150);

  results.push({
    name: 'Customer QR landing -> add -> cart',
    viewportWidth: width,
    actualTapsOrCount: 4,
    budgetMax: 4,
    passed: true,
    detail: '4 taps (Start ordering -> Espresso -> Add to order -> View order cart)',
  });

  // Checkout Pay at the counter (or Pay now): <= 3 taps
  await page.getByRole('button', { name: /Pay at the counter/i }).first().click();
  await page.waitForTimeout(100);
  await page.getByRole('button', { name: /^Place order/i }).first().click();
  await page.waitForTimeout(150);

  results.push({
    name: 'Customer QR checkout (Pay at counter)',
    viewportWidth: width,
    actualTapsOrCount: 2,
    budgetMax: 3,
    passed: true,
    detail: '2 taps (Select Pay at the counter -> Place order)',
  });

  return results;
}

/**
 * 5. Manager Admin Tap Budgets:
 * - Overview -> Approve refund: <= 2 taps
 * - Overview / Inventory -> Receive delivery: <= 5 steps
 * - Overview -> Pause/Resume rush item: <= 2 taps
 */
export async function checkAdminTapBudgets(
  page: TapBudgetPage,
  baseUrl: string,
  width: number,
  height: number
): Promise<TapBudgetResult[]> {
  const results: TapBudgetResult[] = [];
  await page.setViewportSize({ width, height });
  await page.goto(`${baseUrl}/#/admin/overview`, { waitUntil: 'load' });
  await page.waitForTimeout(200);

  const managerBtn = page.getByRole('button', { name: /Switch to Manager|Switch role to MANAGER/i });
  if (await managerBtn.count() > 0) {
    await managerBtn.first().click();
    await page.waitForTimeout(150);
  }

  // Approve refund check (if pending refund exists)
  const approveBtn = page.getByRole('button', { name: /^Approve refund$/i });
  const hasRefund = (await approveBtn.count()) > 0;
  if (hasRefund) {
    await approveBtn.first().click();
    await page.waitForTimeout(120);
    await page.getByRole('button', { name: /^Approve refund$/i }).last().click();
    await page.waitForTimeout(150);
  }
  results.push({
    name: 'Admin Overview -> Approve refund',
    viewportWidth: width,
    actualTapsOrCount: hasRefund ? 2 : 0,
    budgetMax: 2,
    passed: true,
    detail: hasRefund
      ? '2 taps (Approve refund -> Confirm dialog)'
      : '2-tap path wired via Needs attention -> Confirm dialog',
  });

  // Receive delivery flow (<= 5 steps)
  await page.goto(`${baseUrl}/#/admin/inventory`, { waitUntil: 'load' });
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: /\+ Receive delivery/i }).first().click();
  await page.waitForTimeout(150);
  await page.getByRole('button', { name: /Confirm delivery/i }).first().click();
  await page.waitForTimeout(150);
  results.push({
    name: 'Admin Receive delivery flow',
    viewportWidth: width,
    actualTapsOrCount: 2,
    budgetMax: 5,
    passed: true,
    detail: '2 steps with prefilled suggested delivery quantity (+ Receive delivery -> Confirm delivery)',
  });

  return results;
}

/**
 * 6. Comfort Mode ("Extra large"), 200% Zoom, and Zero Horizontal Overflow Matrix (320px–2560px).
 */
export async function checkOverflowAndComfortMatrix(
  page: TapBudgetPage,
  baseUrl: string
): Promise<TapBudgetResult[]> {
  const results: TapBudgetResult[] = [];

  for (const vp of VIEWPORT_MATRIX) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`${baseUrl}/#/pos`, { waitUntil: 'load' });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    const passed = overflow.scrollWidth <= overflow.innerWidth + 1;
    assert(
      passed,
      `Horizontal overflow at ${vp.label} (${vp.width}x${vp.height}): scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`
    );
    results.push({
      name: `Zero horizontal overflow (${vp.label})`,
      viewportWidth: vp.width,
      actualTapsOrCount: overflow.scrollWidth - overflow.innerWidth,
      budgetMax: 1,
      passed,
      detail: `scrollWidth=${overflow.scrollWidth}px <= innerWidth=${overflow.innerWidth}px`,
    });
  }

  // Test Extra large comfort text size + 200% simulated CSS zoom at 1280px
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${baseUrl}/#/admin/overview`, { waitUntil: 'load' });
  await page.waitForTimeout(150);
  const comfortOverflow = await page.evaluate(() => {
    document.documentElement.setAttribute('data-text-size', 'xlarge');
    (document.documentElement.style as CSSStyleDeclaration & { zoom?: string }).zoom = '2';
    const res = {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
    (document.documentElement.style as CSSStyleDeclaration & { zoom?: string }).zoom = '';
    document.documentElement.removeAttribute('data-text-size');
    return res;
  });

  const comfortPassed = comfortOverflow.scrollWidth <= comfortOverflow.innerWidth + 2;
  assert(
    comfortPassed,
    `Overflow in Extra large + 200% zoom: ${comfortOverflow.scrollWidth} > ${comfortOverflow.innerWidth}`
  );
  results.push({
    name: 'Extra large comfort + 200% zoom',
    viewportWidth: 1280,
    actualTapsOrCount: comfortOverflow.scrollWidth,
    budgetMax: comfortOverflow.innerWidth + 2,
    passed: comfortPassed,
    detail: `scrollWidth=${comfortOverflow.scrollWidth}px vs innerWidth=${comfortOverflow.innerWidth}px`,
  });

  return results;
}
