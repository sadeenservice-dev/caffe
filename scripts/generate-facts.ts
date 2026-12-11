import fs from 'node:fs';
import path from 'node:path';
import { api, selectors } from '../src/data/api';
import {
  asId,
  IngredientId,
  ModifierOptionId,
  ProductId,
  TableId,
} from '../src/domain/types';
import { EXPLANATIONS } from '../src/explain/explanations';
import { buildSeedState } from '../src/seed/seed';
import { AlbaStore } from '../src/store/store';

interface ExtractedSnippet {
  id: string;
  file: string;
  startLine: number;
  endLine: number;
  lineCount: number;
  code: string;
}

interface WorkedExampleFact {
  title: string;
  inputSummary: string;
  outputSummary: string;
}

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');
const OUT_DIR = path.join(SRC_DIR, 'generated');
const MAX_SNIPPET_LINES = 20;

function walkFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'generated') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function extractMarkers(files: string[]): Record<string, ExtractedSnippet> {
  const snippets: Record<string, ExtractedSnippet> = {};
  const startRegex = /^\s*(?:\/\/|\/\*)\s*explain:start\s+([a-z0-9-]+)\s*(?:\*\/)?\s*$/;
  const endRegex = /^\s*(?:\/\/|\/\*)\s*explain:end\s+([a-z0-9-]+)\s*(?:\*\/)?\s*$/;

  for (const filePath of files) {
    const relPath = path.relative(ROOT, filePath).replace(/\\/g, '/');
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);

    let currentId: string | null = null;
    let currentStart = 0;
    let buffer: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const startMatch = line.match(startRegex);
      if (startMatch) {
        if (currentId) {
          throw new Error(
            `Nested explain:start "${startMatch[1]}" inside "${currentId}" in ${relPath}:${i + 1}`
          );
        }
        currentId = startMatch[1];
        currentStart = i + 2;
        buffer = [];
        continue;
      }

      const endMatch = line.match(endRegex);
      if (endMatch) {
        if (!currentId || endMatch[1] !== currentId) {
          throw new Error(
            `Mismatched explain:end "${endMatch[1]}" (expected "${currentId}") in ${relPath}:${i + 1}`
          );
        }
        const trimmed = [...buffer];
        while (trimmed.length > 0 && trimmed[0].trim() === '') trimmed.shift();
        while (trimmed.length > 0 && trimmed[trimmed.length - 1].trim() === '') {
          trimmed.pop();
        }
        if (trimmed.length === 0) {
          throw new Error(`Empty explain snippet "${currentId}" in ${relPath}`);
        }
        if (trimmed.length > MAX_SNIPPET_LINES) {
          throw new Error(
            `Explain snippet "${currentId}" in ${relPath} is ${trimmed.length} lines (max ${MAX_SNIPPET_LINES}).`
          );
        }
        snippets[currentId] = {
          id: currentId,
          file: relPath,
          startLine: currentStart,
          endLine: currentStart + trimmed.length - 1,
          lineCount: trimmed.length,
          code: trimmed.join('\n'),
        };
        currentId = null;
        buffer = [];
        continue;
      }

      if (currentId) {
        buffer.push(line);
      }
    }

    if (currentId) {
      throw new Error(`Unclosed explain:start "${currentId}" in ${relPath}`);
    }
  }

  return snippets;
}

function collectDomExplainTags(files: string[]): string[] {
  const ids = new Set<string>();
  const regex = /data-explain=["']([a-z0-9-]+)["']/g;
  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
      ids.add(match[1]);
    }
  }
  return Array.from(ids).sort();
}

function countTestsInFile(relFile: string): number {
  const full = path.join(ROOT, relFile);
  if (!fs.existsSync(full)) return 0;
  const content = fs.readFileSync(full, 'utf8');
  const matches = content.match(/\btest\s*\(/g);
  return matches ? matches.length : 0;
}

function parseDomainEventTypes(): string[] {
  const typesPath = path.join(SRC_DIR, 'domain/types.ts');
  const content = fs.readFileSync(typesPath, 'utf8');
  const blockMatch = content.match(/export type DomainEventType =([\s\S]*?);/);
  if (!blockMatch) {
    throw new Error('Could not parse DomainEventType union in src/domain/types.ts');
  }
  const matches = blockMatch[1].matchAll(/\|\s*'([A-Za-z0-9_]+)'/g);
  return Array.from(matches, (m) => m[1]);
}

function countEntityInterfaces(): number {
  const typesPath = path.join(SRC_DIR, 'domain/types.ts');
  const content = fs.readFileSync(typesPath, 'utf8');
  const matches = content.match(/^export interface\s+[A-Za-z0-9_]+/gm);
  return matches ? matches.length : 0;
}

function readExistingOptionalMetrics(): {
  bundleMetrics?: Record<string, unknown>;
  lighthouseMetrics?: Record<string, unknown>;
} {
  const existingPath = path.join(OUT_DIR, 'facts.json');
  if (!fs.existsSync(existingPath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(existingPath, 'utf8')) as {
      bundleMetrics?: Record<string, unknown>;
      lighthouseMetrics?: Record<string, unknown>;
    };
    return {
      bundleMetrics: parsed.bundleMetrics,
      lighthouseMetrics: parsed.lighthouseMetrics,
    };
  } catch {
    return {};
  }
}

function readDistBundleMetrics(): Record<string, unknown> | undefined {
  const assetsDir = path.join(ROOT, 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) return undefined;
  const files = fs.readdirSync(assetsDir);
  let totalJsBytes = 0;
  let totalCssBytes = 0;
  let largestChunkKb = 0;
  for (const f of files) {
    const stat = fs.statSync(path.join(assetsDir, f));
    if (f.endsWith('.js')) {
      totalJsBytes += stat.size;
      const kb = Math.round((stat.size / 1024) * 10) / 10;
      if (kb > largestChunkKb) largestChunkKb = kb;
    } else if (f.endsWith('.css')) {
      totalCssBytes += stat.size;
    }
  }
  return {
    jsAssetCount: files.filter((f) => f.endsWith('.js')).length,
    totalJsKb: Math.round((totalJsBytes / 1024) * 10) / 10,
    totalCssKb: Math.round((totalCssBytes / 1024) * 10) / 10,
    largestJsChunkKb: largestChunkKb,
  };
}

function computeWorkedExamples(): Record<string, WorkedExampleFact> {
  const store = new AlbaStore(20260512);
  const seedState = buildSeedState(20260512);

  const liveWait = selectors.selectLiveWaitEstimate(seedState, false);
  const rushStore = new AlbaStore(20260512);
  rushStore.runRushScenario();
  const rushWait = selectors.selectLiveWaitEstimate(rushStore.getState(), false);
  const rushState = selectors.selectRushState(rushStore.getState());
  const pauseSug = selectors.selectPauseSuggestions(rushStore.getState())[0];

  const oatAvailBefore = selectors.selectModifierOptionAvailability(
    seedState,
    asId<ModifierOptionId>('opt-milk-oat'),
    'Medium'
  );
  const ordE = store.startOrder({ type: 'TAKE_AWAY', customerName: 'Fact Demo' }).data!;
  store.addLine(ordE.id, {
    productId: asId<ProductId>('prod-latte'),
    qty: 3,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-medium'),
      asId<ModifierOptionId>('opt-milk-oat'),
    ],
  });
  store.sendToStations(ordE.id);
  const oatOnHandAfter = store.getState().ingredients['ing-oat-milk'].onHand;

  const latteCost = selectors.selectProductRecipeCostTable(
    seedState,
    asId<ProductId>('prod-latte')
  );
  const espressoBreak = selectors.selectWhatBreaksIfIngredientOut(
    seedState,
    asId<IngredientId>('ing-espresso-beans')
  );
  const oatLedger = selectors.selectAdminInventoryLedger(seedState).rows.find(
    (r) => r.ingredient.id === asId<IngredientId>('ing-oat-milk')
  );
  const queueTop = selectors.selectTicketQueue(seedState, 'ALL')[0];
  const table3 = selectors.selectResolvedTableToken(seedState, 'table-3');
  const shiftMetrics = selectors.selectActiveShiftMetrics(seedState);

  return {
    'wait-estimate': {
      title: 'Seeded vs Morning Rush Wait Estimate',
      inputSummary: `${seedState.tickets.filter((t) => t.status !== 'DONE').length} open tickets, ${selectors.selectBaristasOnDutyCount(seedState)} baristas on duty`,
      outputSummary: `${liveWait.formattedRange} (${liveWait.reason}) -> ${rushWait.formattedRange} during rush`,
    },
    'pos-wait-estimate-chip': {
      title: 'Live Counter Quote',
      inputSummary: `${selectors.selectBaristasOnDutyCount(seedState)} baristas, ${liveWait.barTicketCount} bar tickets`,
      outputSummary: `${liveWait.formattedRange} (${liveWait.barQueueSeconds}s bar queue)`,
    },
    'rush-and-pause-engine': {
      title: 'Morning Rush Load & Pause Suggestion',
      inputSummary: `${rushWait.barTicketCount} bar tickets (${rushWait.barQueueSeconds}s load)`,
      outputSummary: `${rushState.level}: suggests pausing "${pauseSug?.productName || 'Cold brew'}" saving ~${pauseSug?.estimatedSavedMinutesPerOrder || 1}m/order`,
    },
    'pos-menu-tile-availability': {
      title: '3 Medium Oat Lattes Sold',
      inputSummary: `Start at 660 ml Oat milk (${oatAvailBefore.servingsRemaining} servings left)`,
      outputSummary: `Oat milk drops to ${oatOnHandAfter} ml -> Oat milk option auto-disables across POS & Guest QR`,
    },
    'recipe-cost-and-margin': {
      title: 'Latte Gross Margin Matrix',
      inputSummary: 'Latte Medium $5.10 sell price vs Espresso + Whole Milk recipe',
      outputSummary: `${latteCost?.baseMediumMarginPercent ?? 0}% gross margin ($${((latteCost?.baseMediumCostCents ?? 0) / 100).toFixed(2)} cost)`,
    },
    'recipe-what-breaks-if': {
      title: 'What Breaks If Espresso Beans Hit Zero',
      inputSummary: 'Simulated outage: ing-espresso-beans onHand = 0 g',
      outputSummary: `${espressoBreak?.unavailableProducts.length ?? 0} menu items become unavailable cleanly`,
    },
    'days-of-cover': {
      title: 'Oat Milk 14-Day Cover',
      inputSummary: '660 ml on hand vs 14-day historical + live consumption',
      outputSummary: `${oatLedger?.usageAndCover.daysOfCover ?? 0} days cover (${oatLedger?.usageAndCover.averageDailyUsage ?? 0} ml/day)`,
    },
    'kds-ticket-priority': {
      title: 'Top Priority Station Ticket',
      inputSummary: `${selectors.selectTicketQueue(seedState, 'ALL').length} open station tickets scored`,
      outputSummary: queueTop
        ? `#${queueTop.ticket.orderNumber} (${queueTop.ticket.station}) · ${queueTop.priority.reasons.join(', ') || 'Standard queue'}`
        : 'Queue clear',
    },
    'table-qr-token-resolution': {
      title: 'Table 3 QR Resolution',
      inputSummary: 'Token "table-3" at Tue 08:10 UTC',
      outputSummary: `${table3.valid ? 'Valid' : 'Invalid'} · ${table3.table?.label} (${table3.table?.zone})`,
    },
    'pricing-and-shift-math': {
      title: 'Morning Shift Expected Cash',
      inputSummary: `Float $${((shiftMetrics?.openingFloatCents ?? 0) / 100).toFixed(2)} + cash sales & tips`,
      outputSummary: `Expected drawer cash: $${((shiftMetrics?.expectedCashCents ?? 0) / 100).toFixed(2)}`,
    },
  };
}

function buildEventCatalog(eventTypes: string[]): {
  type: string;
  producer: string;
  effects: string;
}[] {
  return eventTypes.map((type) => {
    if (type.startsWith('Order') || type.startsWith('Line') || type === 'DraftSaved') {
      return {
        type,
        producer: 'Cashier POS / Shared Order Store',
        effects: 'Updates POS ticket, Barista KDS lines, Guest status, and pantry stock',
      };
    }
    if (type.startsWith('Ticket') || type.startsWith('Modification') || type.startsWith('Baristas') || type.startsWith('Rush') || type.startsWith('Pause') || type.startsWith('ProductP') || type.startsWith('ProductR')) {
      return {
        type,
        producer: 'Barista Display (KDS) / Rush Engine',
        effects: 'Recalculates live wait estimates, Call Board status, and item availability',
      };
    }
    if (type.startsWith('Guest') || type === 'CheckMerged' || type === 'PaymentTakenByGuest' || type === 'StaffRequested' || type === 'PickupSlotReserved' || type === 'UnpaidOrderMarked') {
      return {
        type,
        producer: 'Customer QR / Takeaway',
        effects: 'Merges table checks, dispatches station tickets, and alerts counter POS',
      };
    }
    if (type.startsWith('Stock') || type.startsWith('Delivery') || type.startsWith('Waste') || type.startsWith('Reorder')) {
      return {
        type,
        producer: 'Inventory & Recipe Engine',
        effects: 'Appends typed StockMovement, updates days of cover, and toggles option availability',
      };
    }
    return {
      type,
      producer: 'Shift & Manager Admin',
      effects: 'Reconciles cash drawer math, approvals, roster capacity, and audit trail',
    };
  });
}

function main() {
  const codeFiles = walkFiles(SRC_DIR, ['.ts', '.tsx', '.css']);
  const tsxFiles = walkFiles(SRC_DIR, ['.tsx']);

  const snippets = extractMarkers(codeFiles);
  const domExplainIds = collectDomExplainTags(tsxFiles);
  const explanationEntries = Object.values(EXPLANATIONS);

  // Strict verification gates
  for (const domId of domExplainIds) {
    if (!EXPLANATIONS[domId]) {
      throw new Error(
        `DOM attribute data-explain="${domId}" has no matching entry in src/explain/explanations.ts`
      );
    }
  }

  for (const entry of explanationEntries) {
    if (!snippets[entry.codeMarkerId]) {
      throw new Error(
        `Explanation "${entry.id}" references missing code marker "${entry.codeMarkerId}"`
      );
    }
  }

  const eventTypes = parseDomainEventTypes();
  const seedState = buildSeedState(20260512);
  const albaTests = countTestsInFile('src/logic/alba.test.ts');
  const phase7Tests = countTestsInFile('src/logic/phase7.test.ts');
  const previous = readExistingOptionalMetrics();
  const distMetrics = readDistBundleMetrics() || previous.bundleMetrics;

  const facts = {
    generatedAt: new Date().toISOString(),
    surfaces: 4,
    entityTypeCount: countEntityInterfaces(),
    commandCount: Object.keys(api).length - 1, // exclude getState
    selectorCount: Object.keys(selectors).length,
    eventTypeCount: eventTypes.length,
    explainEntryCount: explanationEntries.length,
    snippetCount: Object.keys(snippets).length,
    domExplainTagCount: domExplainIds.length,
    seededCatalog: {
      products: seedState.products.length,
      ingredients: Object.keys(seedState.ingredients).length,
      categories: seedState.categories.length,
      tables: seedState.tables.length,
      staff: seedState.staff.length,
    },
    tests: {
      coreSuite: albaTests,
      portfolioSuite: phase7Tests,
      totalTests: albaTests + phase7Tests,
    },
    eventCatalog: buildEventCatalog(eventTypes),
    workedExamples: computeWorkedExamples(),
    bundleMetrics: distMetrics || null,
    lighthouseMetrics: previous.lighthouseMetrics || null,
  };

  if (
    facts.entityTypeCount < 10 ||
    facts.commandCount < 30 ||
    facts.eventTypeCount < 30 ||
    facts.explainEntryCount < 40
  ) {
    throw new Error('Generated facts validation failed: unexpected low metric counts.');
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(OUT_DIR, 'facts.json'),
    JSON.stringify(facts, null, 2) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'explainSnippets.json'),
    JSON.stringify(snippets, null, 2) + '\n',
    'utf8'
  );

  console.log(
    `Generated src/generated/facts.json & explainSnippets.json: ` +
      `${facts.entityTypeCount} interfaces, ${facts.commandCount} commands, ` +
      `${facts.eventTypeCount} events, ${facts.explainEntryCount} explain entries, ` +
      `${facts.snippetCount} verified <=20-line snippets, ${facts.tests.totalTests} tests.`
  );
}

main();
