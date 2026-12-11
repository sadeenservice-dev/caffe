import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { api } from '../data/api';
import {
  DEMO_JOURNEYS,
  FULL_PORTFOLIO_TOUR,
  getTourDefinition,
  QUICK_LOOK_TOUR,
} from '../demo/journeys';
import { EXPLANATIONS } from '../explain/explanations';
import {
  buildShareableViewUrl,
  parsePortfolioDeepLinks,
} from '../portfolio/deepLinks';

const ROOT = process.cwd();

function collectAllTsxExplainIds(dir: string): string[] {
  const ids = new Set<string>();
  const regex = /data-explain=["']([a-z0-9-]+)["']/g;
  const walk = (d: string) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (['node_modules', 'dist', 'generated'].includes(entry.name)) continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.tsx')) {
        const content = fs.readFileSync(full, 'utf8');
        let m: RegExpExecArray | null;
        while ((m = regex.exec(content)) !== null) {
          ids.add(m[1]);
        }
      }
    }
  };
  walk(dir);
  return Array.from(ids).sort();
}

test('Build-time facts.json & explainSnippets.json exist with strict <= 20-line snippets', () => {
  const factsPath = path.join(ROOT, 'src/generated/facts.json');
  const snippetsPath = path.join(ROOT, 'src/generated/explainSnippets.json');
  assert.equal(fs.existsSync(factsPath), true, 'facts.json must exist');
  assert.equal(fs.existsSync(snippetsPath), true, 'explainSnippets.json must exist');

  const facts = JSON.parse(fs.readFileSync(factsPath, 'utf8')) as {
    surfaces: number;
    entityTypeCount: number;
    commandCount: number;
    eventTypeCount: number;
    explainEntryCount: number;
    snippetCount: number;
    eventCatalog: { type: string; producer: string; effects: string }[];
    workedExamples: Record<string, { title: string; outputSummary: string }>;
  };
  const snippets = JSON.parse(fs.readFileSync(snippetsPath, 'utf8')) as Record<
    string,
    { id: string; file: string; lineCount: number; code: string }
  >;

  assert.equal(facts.surfaces, 4);
  assert.ok(facts.entityTypeCount >= 10);
  assert.ok(facts.commandCount >= 30);
  assert.ok(facts.eventTypeCount >= 30);
  assert.equal(facts.eventCatalog.length, facts.eventTypeCount);
  assert.ok(Object.keys(facts.workedExamples).length >= 8);
  assert.ok(facts.explainEntryCount >= 40);

  for (const snippet of Object.values(snippets)) {
    assert.ok(
      snippet.lineCount > 0 && snippet.lineCount <= 20,
      `Snippet "${snippet.id}" lineCount=${snippet.lineCount} must be 1..20`
    );
    assert.ok(snippet.code.trim().length > 0);
  }

  for (const entry of Object.values(EXPLANATIONS)) {
    assert.ok(
      snippets[entry.codeMarkerId],
      `EXPLANATIONS["${entry.id}"] references missing snippet "${entry.codeMarkerId}"`
    );
  }
});

test('Bidirectional Explain registry coverage across all TSX templates & honesty badges', () => {
  const domIds = collectAllTsxExplainIds(path.join(ROOT, 'src'));
  assert.ok(domIds.length >= 35);

  for (const domId of domIds) {
    assert.ok(
      EXPLANATIONS[domId],
      `DOM data-explain="${domId}" must exist in EXPLANATIONS`
    );
  }

  const areas = new Set(Object.values(EXPLANATIONS).map((e) => e.area));
  assert.deepEqual(
    Array.from(areas).sort(),
    [
      'Barista Display',
      'Cashier POS',
      'Customer QR',
      'Manager Admin',
      'Overview & System',
    ]
  );

  // Honesty check: simulated hardware/payment items are never mislabeled 'live'
  assert.equal(EXPLANATIONS['split-payment-tracker'].status, 'simulated');
  assert.equal(
    EXPLANATIONS['customer-qr-checkout-and-merge'].status,
    'simulated'
  );
});

test('Deep-link parser & shareable URL builder handle valid, unknown, and malformed params cleanly', () => {
  const valid = parsePortfolioDeepLinks(
    '?role=barista&tour=quick&explain=kds-ticket-priority',
    ''
  );
  assert.equal(valid.role, 'BARISTA');
  assert.equal(valid.tourId, 'quick');
  assert.equal(valid.explainId, 'kds-ticket-priority');
  assert.equal(valid.warnings.length, 0);

  const badExplain = parsePortfolioDeepLinks(
    '?explain=does-not-exist&tour=unknown-tour&foo=bar',
    ''
  );
  assert.equal(badExplain.explainId, null);
  assert.equal(badExplain.tourId, null);
  assert.ok(
    badExplain.warnings.some((w) => w.includes("explanation wasn't found"))
  );

  const shareUrl = buildShareableViewUrl({
    origin: 'https://alba.coffee',
    pathname: '/',
    routePath: '/kds',
    role: 'BARISTA',
    explainId: 'kds-ticket-priority',
    tourId: 'quick',
  });
  assert.equal(
    shareUrl,
    'https://alba.coffee/#/kds?role=barista&explain=kds-ticket-priority&tour=quick'
  );
});

test('Quick Look (3 steps) & Full Tour (Journeys A-F) pass live store condition gates via showMe', async () => {
  await api.resetDemo();

  assert.equal(QUICK_LOOK_TOUR.steps.length, 3);
  for (const step of QUICK_LOOK_TOUR.steps) {
    assert.equal(
      step.check(api.getState()),
      false,
      `Quick look step ${step.id} starts unfulfilled on clean seed`
    );
    assert.ok(step.showMe, `Quick look step ${step.id} provides showMe`);
    await step.showMe!();
    assert.equal(
      step.check(api.getState()),
      true,
      `Quick look step ${step.id} passes live check after showMe`
    );
  }

  // Full tour steps match all 6 journeys A..F
  await api.resetDemo();
  assert.equal(
    FULL_PORTFOLIO_TOUR.steps.length,
    DEMO_JOURNEYS.reduce((sum, j) => sum + j.steps.length, 0)
  );
  assert.equal(getTourDefinition('quick')?.id, 'quick');
  assert.equal(getTourDefinition('full')?.id, 'full');
  assert.equal(getTourDefinition('C')?.id, 'C');

  for (const step of FULL_PORTFOLIO_TOUR.steps) {
    if (!step.check(api.getState()) && step.showMe) {
      await step.showMe();
    }
    assert.equal(
      step.check(api.getState()),
      true,
      `Full tour step ${step.id} (${step.title}) passes after action`
    );
  }

  await api.resetDemo();
  assert.equal(api.getState().now, Date.parse('2026-05-12T08:10:00.000Z'));
});
