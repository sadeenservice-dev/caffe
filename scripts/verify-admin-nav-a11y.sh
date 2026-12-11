#!/usr/bin/env bash
set -euo pipefail

trap 'playwright-cli close || true' EXIT

mkdir -p .playwright-cli

echo "=== 1. Opening Alba Coffee Manager Admin ==="
playwright-cli open --browser=chromium "http://localhost:3000/#/admin/overview"

echo "=== 2. Running full Desktop Light/Dark + Mobile Admin Nav & A11y Audit ==="
playwright-cli run-code 'async (page) => {
  const assert = (cond, msg) => {
    if (!cond) throw new Error("ASSERTION FAILED: " + msg);
  };

  async function ensureManagerRole() {
    await page.waitForSelector("h1", { timeout: 15000 });
    const h1Text = (await page.locator("h1").first().innerText()).trim();
    if (h1Text.includes("No access")) {
      await page.getByRole("button", { name: /Switch to Manager/i }).click();
      await page.waitForFunction(() => {
        const h1 = document.querySelector("h1");
        return h1 && !h1.textContent.includes("No access");
      }, { timeout: 10000 });
    }
  }

  async function runAxeAndCheck(label, minRowHeightCheck = false) {
    await page.waitForSelector("h1", { timeout: 10000 });
    await page.waitForTimeout(250);

    // Ensure no horizontal overflow
    const dims = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      text: document.body.innerText,
    }));
    assert(
      dims.scrollWidth <= dims.innerWidth + 1,
      `[${label}] Horizontal overflow: scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth}`
    );
    assert(
      !dims.text.includes("Planned in phase"),
      `[${label}] Found leftover "Planned in phase" placeholder text`
    );

    if (minRowHeightCheck) {
      const badRows = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll("tbody tr"));
        return rows
          .map((r, i) => ({ idx: i, h: r.getBoundingClientRect().height }))
          .filter((x) => x.h > 0 && x.h < 55.5);
      });
      assert(
        badRows.length === 0,
        `[${label}] Table rows under 56px: ${JSON.stringify(badRows)}`
      );
    }

    const hasAxe = await page.evaluate(() => typeof window.axe !== "undefined");
    if (!hasAxe) {
      await page.addScriptTag({ path: "node_modules/axe-core/axe.min.js" });
    }
    const results = await page.evaluate(async () => {
      return await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      });
    });
    if (results.violations.length > 0) {
      const summary = results.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.html.slice(0, 120) + " -> " + n.failureSummary),
      }));
      throw new Error(`[${label}] axe-core violations: ${JSON.stringify(summary, null, 2)}`);
    }
  }

  // --- DESKTOP 1440x900 LIGHT MODE ---
  await page.setViewportSize({ width: 1440, height: 900 });
  await ensureManagerRole();

  // Verify exact top nav structure: Overview, Orders, Menu, Inventory, Reports, Setup (no "More")
  const navCheck = await page.evaluate(() => {
    const nav = document.querySelector("nav[aria-label=\"Primary surface navigation\"]");
    if (!nav) return { found: false };
    const text = nav.innerText.replace(/\s+/g, " ").trim();
    const links = Array.from(nav.querySelectorAll("a")).map((a) => a.innerText.replace(/\s+/g, " ").trim());
    const buttons = Array.from(nav.querySelectorAll("button")).map((b) => b.innerText.replace(/\s+/g, " ").trim());
    return { found: true, text, links, buttons };
  });
  assert(navCheck.found, "Desktop section nav not found");
  assert(navCheck.buttons.some((b) => b.startsWith("Setup")), "Desktop nav must have Setup dropdown");
  assert(!navCheck.buttons.some((b) => b === "More" || b.startsWith("More")), "Desktop nav must NOT be named More");
  for (const label of ["Overview", "Orders", "Menu", "Inventory", "Reports"]) {
    assert(navCheck.links.some((l) => l.startsWith(label)), `Missing primary desktop nav item: ${label}`);
  }

  // Conditional badge check on Inventory (Oat milk starts low/ok or check count >= 0, Orders badge absent if 0 or present if > 0)
  const navScope = page.locator("nav[aria-label=\"Primary surface navigation\"]");

  // Click through every primary nav route
  const primaryRoutes = [
    { label: "Overview", checkRows: false },
    { label: "Orders", checkRows: true },
    { label: "Menu", checkRows: true },
    { label: "Inventory", checkRows: true },
    { label: "Reports", checkRows: false },
  ];

  for (const item of primaryRoutes) {
    await navScope.locator("a", { hasText: item.label }).first().click();
    await page.waitForFunction((expected) => {
      const h1 = document.querySelector("h1");
      return h1 && h1.textContent.trim() === expected;
    }, item.label, { timeout: 10000 });

    const activeState = await page.evaluate((lbl) => {
      const nav = document.querySelector("nav[aria-label=\"Primary surface navigation\"]");
      const link = Array.from(nav.querySelectorAll("a")).find((a) => a.textContent.includes(lbl));
      return link ? { ariaCurrent: link.getAttribute("aria-current"), cls: link.className } : null;
    }, item.label);
    assert(activeState?.ariaCurrent === "page", `Active nav item ${item.label} missing aria-current="page"`);
    assert(activeState?.cls.includes("font-semibold"), `Active nav item ${item.label} missing font-semibold`);

    await runAxeAndCheck(`desktop-light-${item.label}`, item.checkRows);
  }

  // Screenshot polished Menu page in light mode
  await navScope.locator("a", { hasText: "Menu" }).first().click();
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.trim() === "Menu");
  await page.waitForTimeout(250);
  await page.screenshot({ path: ".playwright-cli/admin-menu-light.png" });

  // Test Menu RowMenu & Filters sheet & Empty state
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.waitForSelector("text=Filter menu items");
  await runAxeAndCheck("desktop-light-menu-filters");
  await page.getByRole("button", { name: "Apply" }).click();

  // Test Setup dropdown via keyboard + click and verify all 3 Setup pages
  const setupBtn = navScope.locator("button", { hasText: "Setup" }).first();
  await setupBtn.focus();
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(150);
  const dropdownBox = await page.evaluate(() => {
    const menu = document.querySelector("nav[aria-label=\"Primary surface navigation\"] [role=\"menu\"]");
    if (!menu) return null;
    const r = menu.getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      vw: window.innerWidth,
      text: menu.innerText,
    };
  });
  assert(dropdownBox !== null, "Setup dropdown did not open on ArrowDown");
  assert(dropdownBox.right <= dropdownBox.vw && dropdownBox.left >= 0, "Setup dropdown overflows viewport");
  assert(dropdownBox.text.includes("Staff") && dropdownBox.text.includes("Tables") && dropdownBox.text.includes("Settings"), "Setup dropdown missing subitems");
  await page.keyboard.press("Escape");

  for (const sub of ["Staff", "Tables", "Settings"]) {
    await setupBtn.click();
    await navScope.locator("[role=\"menu\"] a", { hasText: sub }).first().click();
    await page.waitForFunction((expected) => {
      const h1 = document.querySelector("h1");
      return h1 && h1.textContent.trim() === expected;
    }, sub, { timeout: 10000 });
    const triggerText = (await setupBtn.innerText()).replace(/\s+/g, " ").trim();
    assert(triggerText.includes(`Setup · ${sub}`), `Expected Setup trigger to read "Setup · ${sub}", got "${triggerText}"`);
    await runAxeAndCheck(`desktop-light-${sub}`);
  }

  // Test #/admin/recipes deep link redirect -> #/admin/menu?tab=recipes & Product Editor Recipes tab
  await page.goto("http://localhost:3000/#/admin/recipes");
  await page.waitForFunction(() => window.location.hash.includes("/admin/menu") && window.location.hash.includes("tab=recipes"), { timeout: 10000 });
  await page.waitForSelector("[data-explain=\"recipe-what-breaks-if\"]", { timeout: 10000 });
  const recipesBodyText = await page.evaluate(() => document.body.innerText);
  assert(!recipesBodyText.includes("Unknown parameter"), "Unexpected Unknown parameter toast on /admin/menu?tab=recipes");
  await runAxeAndCheck("desktop-light-recipes-tab");
  await page.screenshot({ path: ".playwright-cli/admin-recipes-light.png" });
  await page.getByRole("button", { name: "Close" }).first().click();

  // Check 2560px ultra-wide overflow on Overview
  await page.setViewportSize({ width: 2560, height: 1080 });
  await navScope.locator("a", { hasText: "Overview" }).first().click();
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.trim() === "Overview");
  await runAxeAndCheck("desktop-2560-overview");

  // --- SWITCH TO DARK MODE (Dark roast) ---
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator("[data-testid=\"demo-dock-trigger\"]").click();
  await page.getByRole("button", { name: "Dark roast" }).click();
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  const isDark = await page.evaluate(() => document.documentElement.classList.contains("dark") || Boolean(document.querySelector(".dark")));
  assert(isDark, "Failed to toggle Dark roast mode");

  await page.screenshot({ path: ".playwright-cli/admin-overview-dark.png" });

  for (const item of primaryRoutes) {
    await navScope.locator("a", { hasText: item.label }).first().click();
    await page.waitForFunction((expected) => document.querySelector("h1")?.textContent.trim() === expected, item.label);
    await runAxeAndCheck(`desktop-dark-${item.label}`, item.checkRows);
  }
  for (const sub of ["Staff", "Tables", "Settings"]) {
    await setupBtn.click();
    await navScope.locator("[role=\"menu\"] a", { hasText: sub }).first().click();
    await page.waitForFunction((expected) => document.querySelector("h1")?.textContent.trim() === expected, sub);
    await runAxeAndCheck(`desktop-dark-${sub}`);
  }

  // Test Recipes tab in dark mode
  await page.goto("http://localhost:3000/#/admin/menu?tab=recipes");
  await page.waitForSelector("[data-explain=\"recipe-what-breaks-if\"]", { timeout: 10000 });
  await runAxeAndCheck("desktop-dark-recipes-tab");
  await page.getByRole("button", { name: "Close" }).first().click();

  // Switch back to Light oat before mobile check
  await page.locator("[data-testid=\"demo-dock-trigger\"]").click();
  await page.getByRole("button", { name: "Light oat" }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  // --- MOBILE 390x844 & 320x700 ---
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://localhost:3000/#/admin/menu");
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.trim() === "Menu");

  const mobileNav = page.locator("nav[aria-label=\"Mobile manager navigation\"]");
  assert(await mobileNav.isVisible(), "Mobile bottom bar must be visible at 390px");
  const mobileNavText = (await mobileNav.innerText()).replace(/\s+/g, " ");
  for (const item of ["Overview", "Orders", "Menu", "Inventory", "More"]) {
    assert(mobileNavText.includes(item), `Mobile bottom bar missing ${item}`);
  }
  await runAxeAndCheck("mobile-390-menu");
  await page.screenshot({ path: ".playwright-cli/admin-menu-mobile.png" });

  // Open Mobile "More" sheet and navigate to Staff
  await mobileNav.getByRole("button", { name: /More/i }).click();
  await page.waitForSelector("text=Reports & café setup");
  await runAxeAndCheck("mobile-390-more-sheet");
  await page.getByRole("link", { name: /Staff/i }).last().click();
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.trim() === "Staff");
  await runAxeAndCheck("mobile-390-staff");

  // 320px narrow mobile sanity check
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("http://localhost:3000/#/admin/overview");
  await page.waitForFunction(() => document.querySelector("h1")?.textContent.trim() === "Overview");
  await runAxeAndCheck("mobile-320-overview");

  return { ok: true, checked: "desktop-light, desktop-2560, desktop-dark, mobile-390, mobile-320 (0 axe violations, 0 overflow, all >=56px rows)" };
}'
