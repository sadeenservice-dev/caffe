import { CAFE_CONFIG, CafeConfig } from '../domain/config';
import {
  asId,
  AuditLogEntry,
  AuditLogId,
  Category,
  CategoryId,
  Delivery,
  DeliveryDraft,
  DeliveryId,
  DiningZone,
  DomainEvent,
  DomainEventId,
  GuestSessionState,
  Ingredient,
  IngredientId,
  ModifierGroup,
  ModifierGroupId,
  ModifierOption,
  ModifierOptionId,
  Notification,
  NotificationId,
  Order,
  OrderDraft,
  OrderId,
  OrderLine,
  OrderLineId,
  Payment,
  PaymentId,
  Product,
  ProductId,
  ProductModifierLink,
  Recipe,
  Refund,
  RefundId,
  SessionState,
  Shift,
  ShiftId,
  Staff,
  StaffId,
  StockMovement,
  StockMovementId,
  Table,
  TableId,
  Ticket,
  TicketId,
  WeeklyRoster,
} from '../domain/types';
import { calculateTaxCents } from '../logic/pricing';

/**
 * Deterministic Mulberry32 PRNG so the same seed always produces identical data.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DailyHistoryBucket {
  dateIso: string; // YYYY-MM-DD
  dayLabel: string;
  orderCount: number;
  revenueCents: number;
  morningRushOrders: number;
  lunchBumpOrders: number;
  afternoonOrders: number;
}

export interface AlbaStoreState {
  config: CafeConfig;
  now: number; // Simulated clock epoch ms (Tuesday 08:10)
  playbackSpeed: 1 | 5 | 20;
  session: SessionState;
  categories: Category[];
  products: Product[];
  modifierGroups: ModifierGroup[];
  modifierOptions: ModifierOption[];
  productModifierLinks: ProductModifierLink[];
  ingredients: Record<string, Ingredient>;
  initialIngredientsBaseline: Record<string, Ingredient>;
  recipes: Recipe[];
  tables: Table[];
  zones: DiningZone[];
  staff: Staff[];
  weeklyRoster: WeeklyRoster;
  shifts: Shift[];
  activeShiftId: ShiftId | null;
  orders: Order[];
  activePosOrderId: OrderId | null;
  drafts: OrderDraft[];
  tickets: Ticket[];
  payments: Payment[];
  refunds: Refund[];
  stockMovements: StockMovement[];
  deliveries: (Delivery & { idempotencyKey?: string })[];
  deliveryDrafts: DeliveryDraft[];
  auditLog: AuditLogEntry[];
  notifications: Notification[];
  events: DomainEvent[];
  historicalDailyBuckets: DailyHistoryBucket[];
  historicalProductCounts: Record<string, number>;
  totalHistoricalOrderCount: number;
  nextOrderNumber: number;
  activeJourneyId: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | null;
  activeJourneyStepIndex: number;
  /** Phase 3 KDS UI & Rush state */
  kdsCompactMode: boolean;
  kdsManualCompactOverride?: boolean;
  kdsSoundEnabled: boolean;
  dismissedPauseProductIds: ProductId[];
  lastRushLevel: 'NORMAL' | 'BUSY' | 'RUSH';
  /** Phase 4 Guest QR & Takeaway session state */
  guestSession: GuestSessionState;
  /** Phase 5 Settings undo snapshot & one-time delivery restoration notice */
  settingsUndoSnapshot?: CafeConfig;
  lastDeliveryRestorationNotice?: {
    deliveryId: DeliveryId;
    supplier: string;
    restoredIngredientNames: string[];
    restoredProductNames: string[];
    timestamp: number;
  };
}

// Deterministic Tuesday 08:10:00 UTC-equivalent timestamp: May 12, 2026 08:10:00
export const DEMO_BASE_TIMESTAMP = new Date('2026-05-12T08:10:00.000Z').getTime();

export function buildSeedState(seedNumber = 20260512): AlbaStoreState {
  const rng = createSeededRng(seedNumber);

  // 1. Categories (4)
  const categories: Category[] = [
    { id: asId<CategoryId>('cat-coffee'), name: 'Coffee', slug: 'coffee', sortOrder: 1 },
    { id: asId<CategoryId>('cat-other'), name: 'Other drinks', slug: 'other-drinks', sortOrder: 2 },
    { id: asId<CategoryId>('cat-tea'), name: 'Tea', slug: 'tea', sortOrder: 3 },
    { id: asId<CategoryId>('cat-food'), name: 'Food', slug: 'food', sortOrder: 4 },
  ];

  // 2. Ingredients (20)
  // Note: We track initial baseline + exact movements so initialBaseline + sum(movements.delta) === ingredient.onHand!
  const targetIngredientsList: Ingredient[] = [
    { id: asId<IngredientId>('ing-espresso-beans'), name: 'House espresso beans', unit: 'g', onHand: 14500, reorderLevel: 2500, costPerUnitCents: 4, supplier: 'North Mercer Roastery', isActive: true },
    { id: asId<IngredientId>('ing-decaf-beans'), name: 'Decaf espresso beans', unit: 'g', onHand: 4200, reorderLevel: 800, costPerUnitCents: 4, supplier: 'North Mercer Roastery', isActive: true },
    { id: asId<IngredientId>('ing-cold-brew-conc'), name: 'Cold brew concentrate', unit: 'ml', onHand: 6400, reorderLevel: 1500, costPerUnitCents: 2, supplier: 'North Mercer Roastery', isActive: true },
    { id: asId<IngredientId>('ing-whole-milk'), name: 'Whole milk', unit: 'ml', onHand: 22000, reorderLevel: 4000, costPerUnitCents: 1, isBaseMilk: true, supplier: 'Olympic Dairy & Oat Co.', isActive: true },
    { id: asId<IngredientId>('ing-skim-milk'), name: 'Skim milk', unit: 'ml', onHand: 9000, reorderLevel: 2000, costPerUnitCents: 1, supplier: 'Olympic Dairy & Oat Co.', isActive: true },
    // Oat milk is intentionally seeded at 660 ml (reorderLevel 600 ml), which is 3 servings of 220 ml!
    // Selling 1 medium oat drink brings it to 440 ml (LOW, 2 left). Selling 3 brings it to 0 ml (UNAVAILABLE).
    { id: asId<IngredientId>('ing-oat-milk'), name: 'Oat milk', unit: 'ml', onHand: 660, reorderLevel: 600, costPerUnitCents: 1, supplier: 'Olympic Dairy & Oat Co.', isActive: true },
    { id: asId<IngredientId>('ing-almond-milk'), name: 'Almond milk', unit: 'ml', onHand: 5500, reorderLevel: 1200, costPerUnitCents: 1, supplier: 'Olympic Dairy & Oat Co.', isActive: true },
    { id: asId<IngredientId>('ing-matcha-powder'), name: 'Ceremonial matcha', unit: 'g', onHand: 950, reorderLevel: 200, costPerUnitCents: 18, supplier: 'Kyoto Tea Imports', isActive: true },
    { id: asId<IngredientId>('ing-cocoa-powder'), name: 'Single-origin cocoa', unit: 'g', onHand: 2800, reorderLevel: 500, costPerUnitCents: 5, supplier: 'Cascade Bakery & Provisions', isActive: true },
    { id: asId<IngredientId>('ing-chai-concentrate'), name: 'Masala chai concentrate', unit: 'ml', onHand: 4800, reorderLevel: 1000, costPerUnitCents: 2, supplier: 'Kyoto Tea Imports', isActive: true },
    { id: asId<IngredientId>('ing-vanilla-syrup'), name: 'Madagascar vanilla syrup', unit: 'ml', onHand: 2400, reorderLevel: 500, costPerUnitCents: 2, supplier: 'Cascade Bakery & Provisions', isActive: true },
    { id: asId<IngredientId>('ing-caramel-syrup'), name: 'Salted caramel syrup', unit: 'ml', onHand: 2100, reorderLevel: 500, costPerUnitCents: 2, supplier: 'Cascade Bakery & Provisions', isActive: true },
    { id: asId<IngredientId>('ing-orange-juice'), name: 'Fresh pressed orange juice', unit: 'ml', onHand: 6500, reorderLevel: 1500, costPerUnitCents: 2, supplier: 'Olympic Dairy & Oat Co.', isActive: true },
    { id: asId<IngredientId>('ing-sparkling-water'), name: 'Mineral sparkling water', unit: 'ml', onHand: 9000, reorderLevel: 2000, costPerUnitCents: 1, supplier: 'Cascade Bakery & Provisions', isActive: true },
    { id: asId<IngredientId>('ing-black-tea'), name: 'English breakfast tea', unit: 'pcs', onHand: 180, reorderLevel: 40, costPerUnitCents: 15, supplier: 'Kyoto Tea Imports', isActive: true },
    { id: asId<IngredientId>('ing-green-tea'), name: 'Sencha green tea', unit: 'pcs', onHand: 160, reorderLevel: 40, costPerUnitCents: 18, supplier: 'Kyoto Tea Imports', isActive: true },
    { id: asId<IngredientId>('ing-herbal-tea'), name: 'Mint & chamomile sachets', unit: 'pcs', onHand: 190, reorderLevel: 40, costPerUnitCents: 16, supplier: 'Kyoto Tea Imports', isActive: true },
    { id: asId<IngredientId>('ing-butter-croissant'), name: 'Laminated butter croissant', unit: 'pcs', onHand: 28, reorderLevel: 8, costPerUnitCents: 120, supplier: 'Cascade Bakery & Provisions', isActive: true },
    { id: asId<IngredientId>('ing-almond-croissant'), name: 'Almond frangipane croissant', unit: 'pcs', onHand: 19, reorderLevel: 6, costPerUnitCents: 155, supplier: 'Cascade Bakery & Provisions', isActive: true },
    { id: asId<IngredientId>('ing-bakery-savory'), name: 'Banana bread & sourdough toastie', unit: 'pcs', onHand: 34, reorderLevel: 8, costPerUnitCents: 180, supplier: 'Cascade Bakery & Provisions', isActive: true },
  ];

  // 3. Products (24 in 4 categories)
  const products: Product[] = [
    // Coffee (12)
    {
      id: asId<ProductId>('prod-espresso'),
      name: 'Espresso',
      slug: 'espresso',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 320,
      station: 'BAR',
      prepSeconds: 45,
      isActive: true,
      allergens: [],
      artKey: 'espresso',
      aliases: ['single', 'shot', 'esp'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-double-espresso'),
      name: 'Double espresso',
      slug: 'double-espresso',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 380,
      station: 'BAR',
      prepSeconds: 55,
      isActive: true,
      allergens: [],
      artKey: 'double-espresso',
      aliases: ['doppio', 'double', '2x'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-americano'),
      name: 'Americano',
      slug: 'americano',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 370,
      station: 'BAR',
      prepSeconds: 60,
      isActive: true,
      allergens: [],
      artKey: 'americano',
      aliases: ['black coffee', 'long black'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-cappuccino'),
      name: 'Cappuccino',
      slug: 'cappuccino',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 440,
      station: 'BAR',
      prepSeconds: 90,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'cappuccino',
      aliases: ['cap', 'capp'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-latte'),
      name: 'Latte',
      slug: 'latte',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 460,
      station: 'BAR',
      prepSeconds: 95,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'latte',
      aliases: ['cafe latte', 'milk coffee'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-flat-white'),
      name: 'Flat white',
      slug: 'flat-white',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 450,
      station: 'BAR',
      prepSeconds: 85,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'flat-white',
      aliases: ['flat', 'fw'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-mocha'),
      name: 'Mocha',
      slug: 'mocha',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 510,
      station: 'BAR',
      prepSeconds: 110,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'mocha',
      aliases: ['chocolate coffee', 'mocaccino'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-cortado'),
      name: 'Cortado',
      slug: 'cortado',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 410,
      station: 'BAR',
      prepSeconds: 70,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'cortado',
      aliases: ['gibraltar', 'piccolo'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-iced-latte'),
      name: 'Iced latte',
      slug: 'iced-latte',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 490,
      station: 'BAR',
      prepSeconds: 85,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'iced-latte',
      aliases: ['cold latte', 'iced'],
      defaultTemperature: 'Iced',
    },
    {
      id: asId<ProductId>('prod-cold-brew'),
      name: 'Cold brew',
      slug: 'cold-brew',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 480,
      station: 'BAR',
      prepSeconds: 50,
      isActive: true,
      allergens: [],
      artKey: 'cold-brew',
      aliases: ['coldbrew', 'cb', 'nitro'],
      defaultTemperature: 'Iced',
    },
    {
      id: asId<ProductId>('prod-iced-americano'),
      name: 'Iced americano',
      slug: 'iced-americano',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 400,
      station: 'BAR',
      prepSeconds: 55,
      isActive: true,
      allergens: [],
      artKey: 'iced-americano',
      aliases: ['iced black'],
      defaultTemperature: 'Iced',
    },
    {
      id: asId<ProductId>('prod-matcha-latte'),
      name: 'Matcha latte',
      slug: 'matcha-latte',
      categoryId: asId<CategoryId>('cat-coffee'),
      basePriceCents: 520,
      station: 'BAR',
      prepSeconds: 115,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'matcha-latte',
      aliases: ['green tea latte', 'matcha'],
      defaultTemperature: 'Hot',
    },

    // Other drinks (4)
    {
      id: asId<ProductId>('prod-hot-chocolate'),
      name: 'Hot chocolate',
      slug: 'hot-chocolate',
      categoryId: asId<CategoryId>('cat-other'),
      basePriceCents: 430,
      station: 'BAR',
      prepSeconds: 90,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'hot-chocolate',
      aliases: ['cocoa', 'hot cocoa'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-chai-latte'),
      name: 'Chai latte',
      slug: 'chai-latte',
      categoryId: asId<CategoryId>('cat-other'),
      basePriceCents: 470,
      station: 'BAR',
      prepSeconds: 95,
      isActive: true,
      allergens: ['Dairy'],
      artKey: 'chai-latte',
      aliases: ['masala chai', 'spiced chai'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-orange-juice'),
      name: 'Fresh orange juice',
      slug: 'fresh-orange-juice',
      categoryId: asId<CategoryId>('cat-other'),
      basePriceCents: 490,
      station: 'BAR',
      prepSeconds: 45,
      isActive: true,
      allergens: [],
      artKey: 'orange-juice',
      aliases: ['oj', 'juice'],
      defaultTemperature: 'Iced',
    },
    {
      id: asId<ProductId>('prod-sparkling-water'),
      name: 'Sparkling water',
      slug: 'sparkling-water',
      categoryId: asId<CategoryId>('cat-other'),
      basePriceCents: 310,
      station: 'BAR',
      prepSeconds: 25,
      isActive: true,
      allergens: [],
      artKey: 'sparkling-water',
      aliases: ['fizzy water', 'mineral water', 'soda'],
      defaultTemperature: 'Iced',
    },

    // Tea (4)
    {
      id: asId<ProductId>('prod-english-breakfast'),
      name: 'English breakfast',
      slug: 'english-breakfast',
      categoryId: asId<CategoryId>('cat-tea'),
      basePriceCents: 360,
      station: 'BAR',
      prepSeconds: 50,
      isActive: true,
      allergens: [],
      artKey: 'tea-cup',
      aliases: ['black tea', 'breakfast tea'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-green-tea'),
      name: 'Green tea',
      slug: 'green-tea',
      categoryId: asId<CategoryId>('cat-tea'),
      basePriceCents: 360,
      station: 'BAR',
      prepSeconds: 50,
      isActive: true,
      allergens: [],
      artKey: 'tea-cup',
      aliases: ['sencha', 'japanese green'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-mint-tea'),
      name: 'Mint tea',
      slug: 'mint-tea',
      categoryId: asId<CategoryId>('cat-tea'),
      basePriceCents: 360,
      station: 'BAR',
      prepSeconds: 50,
      isActive: true,
      allergens: [],
      artKey: 'tea-cup',
      aliases: ['peppermint', 'herbal mint'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-chamomile-tea'),
      name: 'Chamomile',
      slug: 'chamomile',
      categoryId: asId<CategoryId>('cat-tea'),
      basePriceCents: 360,
      station: 'BAR',
      prepSeconds: 50,
      isActive: true,
      allergens: [],
      artKey: 'tea-cup',
      aliases: ['camomile', 'herbal'],
      defaultTemperature: 'Hot',
    },

    // Food (4)
    {
      id: asId<ProductId>('prod-butter-croissant'),
      name: 'Butter croissant',
      slug: 'butter-croissant',
      categoryId: asId<CategoryId>('cat-food'),
      basePriceCents: 390,
      station: 'KITCHEN',
      prepSeconds: 60,
      isActive: true,
      allergens: ['Gluten', 'Dairy'],
      artKey: 'croissant',
      aliases: ['pastry', 'plain croissant'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-almond-croissant'),
      name: 'Almond croissant',
      slug: 'almond-croissant',
      categoryId: asId<CategoryId>('cat-food'),
      basePriceCents: 450,
      station: 'KITCHEN',
      prepSeconds: 70,
      isActive: true,
      allergens: ['Gluten', 'Dairy', 'Nut'],
      artKey: 'almond-croissant',
      aliases: ['frangipane', 'nut croissant'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-banana-bread'),
      name: 'Banana bread',
      slug: 'banana-bread',
      categoryId: asId<CategoryId>('cat-food'),
      basePriceCents: 420,
      station: 'KITCHEN',
      prepSeconds: 75,
      isActive: true,
      allergens: ['Gluten', 'Dairy'],
      artKey: 'banana-bread',
      aliases: ['loaf', 'banana loaf'],
      defaultTemperature: 'Hot',
    },
    {
      id: asId<ProductId>('prod-cheese-toastie'),
      name: 'Cheese toastie',
      slug: 'cheese-toastie',
      categoryId: asId<CategoryId>('cat-food'),
      basePriceCents: 680,
      station: 'KITCHEN',
      prepSeconds: 180,
      isActive: true,
      allergens: ['Gluten', 'Dairy'],
      artKey: 'toastie',
      aliases: ['grilled cheese', 'melt', 'sandwich'],
      defaultTemperature: 'Hot',
    },
  ];

  // 4. Modifier Groups & Options
  const modifierGroups: ModifierGroup[] = [
    {
      id: asId<ModifierGroupId>('grp-size'),
      code: 'SIZE',
      name: 'Size',
      required: true,
      minChoices: 1,
      maxChoices: 1,
    },
    {
      id: asId<ModifierGroupId>('grp-milk'),
      code: 'MILK',
      name: 'Milk',
      required: true,
      minChoices: 1,
      maxChoices: 1,
    },
    {
      id: asId<ModifierGroupId>('grp-temp'),
      code: 'TEMPERATURE',
      name: 'Temperature',
      required: false,
      minChoices: 1,
      maxChoices: 1,
    },
    {
      id: asId<ModifierGroupId>('grp-shots'),
      code: 'SHOTS',
      name: 'Espresso & roast',
      required: false,
      minChoices: 0,
      maxChoices: 2,
    },
    {
      id: asId<ModifierGroupId>('grp-sugar'),
      code: 'SUGAR',
      name: 'Sweetness & syrups',
      required: false,
      minChoices: 0,
      maxChoices: 2,
    },
    {
      id: asId<ModifierGroupId>('grp-extras'),
      code: 'EXTRAS',
      name: 'Preparation & extras',
      required: false,
      minChoices: 0,
      maxChoices: 2,
    },
  ];

  const modifierOptions: ModifierOption[] = [
    // SIZE: Small +$0.00, Medium +$0.50, Large +$1.00
    {
      id: asId<ModifierOptionId>('opt-size-small'),
      groupId: asId<ModifierGroupId>('grp-size'),
      groupCode: 'SIZE',
      name: 'Small',
      shortLabel: '8 oz',
      priceDeltaCents: 0,
      prepSecondsDelta: -10,
    },
    {
      id: asId<ModifierOptionId>('opt-size-medium'),
      groupId: asId<ModifierGroupId>('grp-size'),
      groupCode: 'SIZE',
      name: 'Medium',
      shortLabel: '12 oz',
      priceDeltaCents: 50,
      prepSecondsDelta: 0,
    },
    {
      id: asId<ModifierOptionId>('opt-size-large'),
      groupId: asId<ModifierGroupId>('grp-size'),
      groupCode: 'SIZE',
      name: 'Large',
      shortLabel: '16 oz',
      priceDeltaCents: 100,
      prepSecondsDelta: 15,
    },

    // MILK: Whole +$0.00, Skim +$0.00, Oat +$0.60, Almond +$0.60
    {
      id: asId<ModifierOptionId>('opt-milk-whole'),
      groupId: asId<ModifierGroupId>('grp-milk'),
      groupCode: 'MILK',
      name: 'Whole milk',
      shortLabel: 'Whole',
      priceDeltaCents: 0,
      prepSecondsDelta: 0,
      recipeDelta: {
        ingredientId: asId<IngredientId>('ing-whole-milk'),
        quantityDelta: 220,
        replacesBaseMilk: true,
        scaleWithSize: true,
      },
    },
    {
      id: asId<ModifierOptionId>('opt-milk-skim'),
      groupId: asId<ModifierGroupId>('grp-milk'),
      groupCode: 'MILK',
      name: 'Skim milk',
      shortLabel: 'Skim',
      priceDeltaCents: 0,
      prepSecondsDelta: 0,
      recipeDelta: {
        ingredientId: asId<IngredientId>('ing-skim-milk'),
        quantityDelta: 220,
        replacesBaseMilk: true,
        scaleWithSize: true,
      },
    },
    {
      id: asId<ModifierOptionId>('opt-milk-oat'),
      groupId: asId<ModifierGroupId>('grp-milk'),
      groupCode: 'MILK',
      name: 'Oat milk',
      shortLabel: 'Oat',
      priceDeltaCents: 60,
      prepSecondsDelta: 5,
      recipeDelta: {
        ingredientId: asId<IngredientId>('ing-oat-milk'),
        quantityDelta: 220,
        replacesBaseMilk: true,
        scaleWithSize: true,
      },
    },
    {
      id: asId<ModifierOptionId>('opt-milk-almond'),
      groupId: asId<ModifierGroupId>('grp-milk'),
      groupCode: 'MILK',
      name: 'Almond milk',
      shortLabel: 'Almond',
      priceDeltaCents: 60,
      prepSecondsDelta: 5,
      recipeDelta: {
        ingredientId: asId<IngredientId>('ing-almond-milk'),
        quantityDelta: 220,
        replacesBaseMilk: true,
        scaleWithSize: true,
      },
    },

    // TEMPERATURE
    {
      id: asId<ModifierOptionId>('opt-temp-hot'),
      groupId: asId<ModifierGroupId>('grp-temp'),
      groupCode: 'TEMPERATURE',
      name: 'Hot',
      shortLabel: 'Hot',
      priceDeltaCents: 0,
      prepSecondsDelta: 0,
    },
    {
      id: asId<ModifierOptionId>('opt-temp-iced'),
      groupId: asId<ModifierGroupId>('grp-temp'),
      groupCode: 'TEMPERATURE',
      name: 'Iced',
      shortLabel: 'Iced',
      priceDeltaCents: 0,
      prepSecondsDelta: -5,
    },

    // SHOTS
    {
      id: asId<ModifierOptionId>('opt-shot-extra'),
      groupId: asId<ModifierGroupId>('grp-shots'),
      groupCode: 'SHOTS',
      name: 'Extra shot',
      shortLabel: '+1 shot',
      priceDeltaCents: 80,
      prepSecondsDelta: 20,
      recipeDelta: {
        ingredientId: asId<IngredientId>('ing-espresso-beans'),
        quantityDelta: 18,
      },
    },
    {
      id: asId<ModifierOptionId>('opt-shot-decaf'),
      groupId: asId<ModifierGroupId>('grp-shots'),
      groupCode: 'SHOTS',
      name: 'Decaf beans',
      shortLabel: 'Decaf',
      priceDeltaCents: 0,
      prepSecondsDelta: 10,
      recipeDelta: {
        ingredientId: asId<IngredientId>('ing-decaf-beans'),
        quantityDelta: 18,
      },
    },

    // SUGAR & SYRUPS
    {
      id: asId<ModifierOptionId>('opt-syrup-vanilla'),
      groupId: asId<ModifierGroupId>('grp-sugar'),
      groupCode: 'SUGAR',
      name: 'Vanilla syrup',
      shortLabel: 'Vanilla',
      priceDeltaCents: 50,
      prepSecondsDelta: 5,
      recipeDelta: {
        ingredientId: asId<IngredientId>('ing-vanilla-syrup'),
        quantityDelta: 20,
      },
    },
    {
      id: asId<ModifierOptionId>('opt-syrup-caramel'),
      groupId: asId<ModifierGroupId>('grp-sugar'),
      groupCode: 'SUGAR',
      name: 'Caramel syrup',
      shortLabel: 'Caramel',
      priceDeltaCents: 50,
      prepSecondsDelta: 5,
      recipeDelta: {
        ingredientId: asId<IngredientId>('ing-caramel-syrup'),
        quantityDelta: 20,
      },
    },

    // EXTRAS
    {
      id: asId<ModifierOptionId>('opt-extra-warmed'),
      groupId: asId<ModifierGroupId>('grp-extras'),
      groupCode: 'EXTRAS',
      name: 'Warmed in oven',
      shortLabel: 'Warmed',
      priceDeltaCents: 0,
      prepSecondsDelta: 45,
    },
    {
      id: asId<ModifierOptionId>('opt-extra-cinnamon'),
      groupId: asId<ModifierGroupId>('grp-extras'),
      groupCode: 'EXTRAS',
      name: 'Cinnamon dusting',
      shortLabel: 'Cinnamon',
      priceDeltaCents: 0,
      prepSecondsDelta: 5,
    },
  ];

  // 5. ProductModifierLinks
  // Milk-based coffee & drinks get SIZE + MILK + TEMPERATURE + SHOTS + SUGAR
  const milkDrinkIds = [
    'prod-cappuccino',
    'prod-latte',
    'prod-flat-white',
    'prod-mocha',
    'prod-iced-latte',
    'prod-matcha-latte',
    'prod-hot-chocolate',
    'prod-chai-latte',
  ];

  const sizedBlackDrinkIds = [
    'prod-americano',
    'prod-cold-brew',
    'prod-iced-americano',
  ];

  const productModifierLinks: ProductModifierLink[] = [];

  for (const p of products) {
    if (milkDrinkIds.includes(p.id)) {
      productModifierLinks.push(
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-size'),
          requiredOverride: true,
          defaultOptionId: asId<ModifierOptionId>('opt-size-small'),
        },
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-milk'),
          requiredOverride: true,
          defaultOptionId: asId<ModifierOptionId>('opt-milk-whole'),
        },
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-temp'),
          requiredOverride: false,
          defaultOptionId:
            p.defaultTemperature === 'Iced'
              ? asId<ModifierOptionId>('opt-temp-iced')
              : asId<ModifierOptionId>('opt-temp-hot'),
        },
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-shots'),
          requiredOverride: false,
        },
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-sugar'),
          requiredOverride: false,
        }
      );
    } else if (sizedBlackDrinkIds.includes(p.id)) {
      productModifierLinks.push(
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-size'),
          requiredOverride: true,
          defaultOptionId: asId<ModifierOptionId>('opt-size-small'),
        },
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-temp'),
          requiredOverride: false,
          defaultOptionId:
            p.defaultTemperature === 'Iced'
              ? asId<ModifierOptionId>('opt-temp-iced')
              : asId<ModifierOptionId>('opt-temp-hot'),
        },
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-shots'),
          requiredOverride: false,
        },
        {
          productId: p.id,
          groupId: asId<ModifierGroupId>('grp-sugar'),
          requiredOverride: false,
        }
      );
    } else if (p.id === 'prod-cortado') {
      productModifierLinks.push({
        productId: p.id,
        groupId: asId<ModifierGroupId>('grp-milk'),
        requiredOverride: true,
        defaultOptionId: asId<ModifierOptionId>('opt-milk-whole'),
      });
    } else if (p.id === 'prod-espresso' || p.id === 'prod-double-espresso') {
      productModifierLinks.push({
        productId: p.id,
        groupId: asId<ModifierGroupId>('grp-shots'),
        requiredOverride: false,
      });
    } else if (p.categoryId === 'cat-tea') {
      productModifierLinks.push({
        productId: p.id,
        groupId: asId<ModifierGroupId>('grp-sugar'),
        requiredOverride: false,
      });
    } else if (p.categoryId === 'cat-food') {
      productModifierLinks.push({
        productId: p.id,
        groupId: asId<ModifierGroupId>('grp-extras'),
        requiredOverride: false,
      });
    }
  }

  // 6. Recipes for every product
  const recipes: Recipe[] = [
    {
      id: 'rec-espresso',
      productId: asId<ProductId>('prod-espresso'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 }],
    },
    {
      id: 'rec-double-espresso',
      productId: asId<ProductId>('prod-double-espresso'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 22 }],
    },
    {
      id: 'rec-americano',
      productId: asId<ProductId>('prod-americano'),
      size: 'Medium',
      lines: [{ ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 }],
    },
    {
      id: 'rec-cappuccino',
      productId: asId<ProductId>('prod-cappuccino'),
      size: 'Medium',
      lines: [
        { ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 180 },
      ],
    },
    {
      id: 'rec-latte',
      productId: asId<ProductId>('prod-latte'),
      size: 'Medium',
      lines: [
        { ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 220 },
      ],
    },
    {
      id: 'rec-flat-white',
      productId: asId<ProductId>('prod-flat-white'),
      size: 'Medium',
      lines: [
        { ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 20 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 180 },
      ],
    },
    {
      id: 'rec-mocha',
      productId: asId<ProductId>('prod-mocha'),
      size: 'Medium',
      lines: [
        { ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 },
        { ingredientId: asId<IngredientId>('ing-cocoa-powder'), quantity: 25 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 200 },
      ],
    },
    {
      id: 'rec-cortado',
      productId: asId<ProductId>('prod-cortado'),
      size: 'Standard',
      lines: [
        { ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 110 },
      ],
    },
    {
      id: 'rec-iced-latte',
      productId: asId<ProductId>('prod-iced-latte'),
      size: 'Medium',
      lines: [
        { ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 220 },
      ],
    },
    {
      id: 'rec-cold-brew',
      productId: asId<ProductId>('prod-cold-brew'),
      size: 'Medium',
      lines: [{ ingredientId: asId<IngredientId>('ing-cold-brew-conc'), quantity: 180 }],
    },
    {
      id: 'rec-iced-americano',
      productId: asId<ProductId>('prod-iced-americano'),
      size: 'Medium',
      lines: [{ ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 }],
    },
    {
      id: 'rec-matcha-latte',
      productId: asId<ProductId>('prod-matcha-latte'),
      size: 'Medium',
      lines: [
        { ingredientId: asId<IngredientId>('ing-matcha-powder'), quantity: 6 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 220 },
      ],
    },
    {
      id: 'rec-hot-chocolate',
      productId: asId<ProductId>('prod-hot-chocolate'),
      size: 'Medium',
      lines: [
        { ingredientId: asId<IngredientId>('ing-cocoa-powder'), quantity: 30 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 220 },
      ],
    },
    {
      id: 'rec-chai-latte',
      productId: asId<ProductId>('prod-chai-latte'),
      size: 'Medium',
      lines: [
        { ingredientId: asId<IngredientId>('ing-chai-concentrate'), quantity: 90 },
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 180 },
      ],
    },
    {
      id: 'rec-orange-juice',
      productId: asId<ProductId>('prod-orange-juice'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-orange-juice'), quantity: 280 }],
    },
    {
      id: 'rec-sparkling-water',
      productId: asId<ProductId>('prod-sparkling-water'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-sparkling-water'), quantity: 330 }],
    },
    {
      id: 'rec-english-breakfast',
      productId: asId<ProductId>('prod-english-breakfast'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-black-tea'), quantity: 1 }],
    },
    {
      id: 'rec-green-tea',
      productId: asId<ProductId>('prod-green-tea'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-green-tea'), quantity: 1 }],
    },
    {
      id: 'rec-mint-tea',
      productId: asId<ProductId>('prod-mint-tea'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-herbal-tea'), quantity: 1 }],
    },
    {
      id: 'rec-chamomile-tea',
      productId: asId<ProductId>('prod-chamomile-tea'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-herbal-tea'), quantity: 1 }],
    },
    {
      id: 'rec-butter-croissant',
      productId: asId<ProductId>('prod-butter-croissant'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-butter-croissant'), quantity: 1 }],
    },
    {
      id: 'rec-almond-croissant',
      productId: asId<ProductId>('prod-almond-croissant'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-almond-croissant'), quantity: 1 }],
    },
    {
      id: 'rec-banana-bread',
      productId: asId<ProductId>('prod-banana-bread'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-bakery-savory'), quantity: 1 }],
    },
    {
      id: 'rec-cheese-toastie',
      productId: asId<ProductId>('prod-cheese-toastie'),
      size: 'Standard',
      lines: [{ ingredientId: asId<IngredientId>('ing-bakery-savory'), quantity: 1 }],
    },
  ];

  // 7. Tables & Zones (12 tables in 2 zones: Main Room T1-T8, Courtyard T9-T12)
  const zones: DiningZone[] = [
    { id: 'zone-main', name: 'Main Room', sortOrder: 1 },
    { id: 'zone-courtyard', name: 'Courtyard', sortOrder: 2 },
  ];

  const tables: Table[] = [];
  for (let i = 1; i <= 12; i++) {
    const zone = i <= 8 ? 'Main Room' : 'Courtyard';
    const seats = i % 3 === 0 ? 4 : 2;
    tables.push({
      id: asId<TableId>(`table-${i}`),
      label: `Table ${i}`,
      zone,
      seats,
      qrToken: `alba-t${i}-qr`,
      isActive: true,
    });
  }

  // 8. Staff (3 per role = 9 total) & Weekly Roster
  const staff: Staff[] = [
    { id: asId<StaffId>('staff-cashier-1'), name: 'Maya Lin', role: 'CASHIER', isOnDuty: true, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 5 * 60 * 1000, shiftsWorkedThisWeek: 4 },
    { id: asId<StaffId>('staff-cashier-2'), name: 'Jonas Vance', role: 'CASHIER', isOnDuty: false, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 18 * 3600 * 1000, shiftsWorkedThisWeek: 3 },
    { id: asId<StaffId>('staff-cashier-3'), name: 'Elena Rostova', role: 'CASHIER', isOnDuty: false, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 36 * 3600 * 1000, shiftsWorkedThisWeek: 3 },
    { id: asId<StaffId>('staff-barista-1'), name: 'Mateo Silva', role: 'BARISTA', isOnDuty: true, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 2 * 60 * 1000, shiftsWorkedThisWeek: 5 },
    { id: asId<StaffId>('staff-barista-2'), name: 'Sora Takahashi', role: 'BARISTA', isOnDuty: true, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000, shiftsWorkedThisWeek: 4 },
    { id: asId<StaffId>('staff-barista-3'), name: 'Liam O’Connor', role: 'BARISTA', isOnDuty: false, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 16 * 3600 * 1000, shiftsWorkedThisWeek: 3 },
    { id: asId<StaffId>('staff-manager-1'), name: 'Clara Solis', role: 'MANAGER', isOnDuty: true, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 60 * 1000, shiftsWorkedThisWeek: 5 },
    { id: asId<StaffId>('staff-manager-2'), name: 'Devon Brooks', role: 'MANAGER', isOnDuty: false, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 20 * 3600 * 1000, shiftsWorkedThisWeek: 4 },
    { id: asId<StaffId>('staff-manager-3'), name: 'Nadia Haddad', role: 'MANAGER', isOnDuty: false, isActive: true, lastActiveAt: DEMO_BASE_TIMESTAMP - 40 * 3600 * 1000, shiftsWorkedThisWeek: 3 },
  ];

  const morningSlot: StaffId[] = [
    asId<StaffId>('staff-cashier-1'),
    asId<StaffId>('staff-barista-1'),
    asId<StaffId>('staff-barista-2'),
    asId<StaffId>('staff-manager-1'),
  ];
  const middaySlot: StaffId[] = [
    asId<StaffId>('staff-cashier-2'),
    asId<StaffId>('staff-barista-1'),
    asId<StaffId>('staff-barista-3'),
    asId<StaffId>('staff-manager-1'),
  ];
  const afternoonSlot: StaffId[] = [
    asId<StaffId>('staff-cashier-3'),
    asId<StaffId>('staff-barista-2'),
    asId<StaffId>('staff-barista-3'),
    asId<StaffId>('staff-manager-2'),
  ];

  const weeklyRoster: WeeklyRoster = {
    MON: { MORNING: [...morningSlot], MIDDAY: [...middaySlot], AFTERNOON: [...afternoonSlot] },
    TUE: { MORNING: [...morningSlot], MIDDAY: [...middaySlot], AFTERNOON: [...afternoonSlot] },
    WED: { MORNING: [...morningSlot], MIDDAY: [...middaySlot], AFTERNOON: [...afternoonSlot] },
    THU: { MORNING: [...morningSlot], MIDDAY: [...middaySlot], AFTERNOON: [...afternoonSlot] },
    FRI: { MORNING: [...morningSlot], MIDDAY: [...middaySlot], AFTERNOON: [...afternoonSlot] },
    SAT: {
      MORNING: [...morningSlot, asId<StaffId>('staff-barista-3')],
      MIDDAY: [...middaySlot, asId<StaffId>('staff-barista-2')],
      AFTERNOON: [...afternoonSlot],
    },
    SUN: {
      MORNING: [...morningSlot, asId<StaffId>('staff-barista-3')],
      MIDDAY: [...middaySlot],
      AFTERNOON: [...afternoonSlot],
    },
  };

  // 9. Deterministic 14-day Order History (~2,100 orders across 14 days)
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const historicalDailyBuckets: DailyHistoryBucket[] = [];
  const historicalProductCounts: Record<string, number> = {};
  for (const p of products) {
    historicalProductCounts[p.id] = 0;
  }

  // Weight products realistically so Latte, Flat white, Cappuccino, Cold brew, Butter croissant lead "Most ordered"
  const popularityWeights: Record<string, number> = {
    'prod-latte': 22,
    'prod-flat-white': 18,
    'prod-cappuccino': 16,
    'prod-cold-brew': 14,
    'prod-butter-croissant': 13,
    'prod-americano': 11,
    'prod-iced-latte': 10,
    'prod-espresso': 8,
    'prod-matcha-latte': 8,
    'prod-almond-croissant': 7,
    'prod-cheese-toastie': 7,
    'prod-cortado': 6,
    'prod-mocha': 6,
    'prod-chai-latte': 5,
    'prod-banana-bread': 5,
    'prod-double-espresso': 4,
    'prod-iced-americano': 4,
    'prod-hot-chocolate': 3,
    'prod-orange-juice': 3,
    'prod-sparkling-water': 2,
    'prod-english-breakfast': 2,
    'prod-green-tea': 2,
    'prod-mint-tea': 1,
    'prod-chamomile-tea': 1,
  };

  let totalHistoricalOrderCount = 0;
  const oneDayMs = 24 * 60 * 60 * 1000;

  for (let d = 14; d >= 1; d--) {
    const dayDate = new Date(DEMO_BASE_TIMESTAMP - d * oneDayMs);
    const dateIso = dayDate.toISOString().slice(0, 10);
    const dayLabel = `${dayNames[dayDate.getUTCDay()]} ${dateIso.slice(5)}`;
    const isWeekend = dayDate.getUTCDay() === 0 || dayDate.getUTCDay() === 6;

    const baseOrders = isWeekend ? 168 : 145;
    const variance = Math.floor((rng() - 0.5) * 20);
    const orderCount = baseOrders + variance; // ~150/day * 14 = ~2,100 orders
    totalHistoricalOrderCount += orderCount;

    const morningRushOrders = Math.round(orderCount * 0.56);
    const lunchBumpOrders = Math.round(orderCount * 0.28);
    const afternoonOrders = orderCount - morningRushOrders - lunchBumpOrders;

    let dayRevenueCents = 0;
    for (let o = 0; o < orderCount; o++) {
      // 1 to 3 items per order
      const itemCount = rng() < 0.55 ? 1 : rng() < 0.85 ? 2 : 3;
      for (let itemIdx = 0; itemIdx < itemCount; itemIdx++) {
        // Weighted pick
        const totalWeight = products.reduce(
          (s, p) => s + (popularityWeights[p.id] || 1),
          0
        );
        let pick = rng() * totalWeight;
        let chosen = products[0];
        for (const p of products) {
          pick -= popularityWeights[p.id] || 1;
          if (pick <= 0) {
            chosen = p;
            break;
          }
        }
        historicalProductCounts[chosen.id] =
          (historicalProductCounts[chosen.id] || 0) + 1;
        dayRevenueCents += chosen.basePriceCents + (rng() < 0.4 ? 60 : 0);
      }
    }

    const withTax =
      dayRevenueCents +
      calculateTaxCents(dayRevenueCents, CAFE_CONFIG.defaultTaxRateBasisPoints);

    historicalDailyBuckets.push({
      dateIso,
      dayLabel,
      orderCount,
      revenueCents: withTax,
      morningRushOrders,
      lunchBumpOrders,
      afternoonOrders,
    });
  }

  // 10. Active Shift (opened at 06:30 today by Maya Lin with $250.00 float)
  const shiftOpenedAt = DEMO_BASE_TIMESTAMP - 100 * 60 * 1000; // 06:30
  const activeShiftId = asId<ShiftId>('shift-today-1');

  // 11. Today's Live Orders, Tickets, Payments, Refunds, and Stock Movements
  // Let's construct today's orders so that every number (shift cash, revenue, stock movements, ingredient levels) is 100% consistent.
  const orders: Order[] = [];
  const tickets: Ticket[] = [];
  const payments: Payment[] = [];
  const refunds: Refund[] = [];
  const stockMovements: StockMovement[] = [];

  // Order #101: Closed & Served earlier this morning (07:45) — paid in CASH
  const order101Id = asId<OrderId>('ord-101');
  const line101aId = asId<OrderLineId>('line-101-a');
  const line101bId = asId<OrderLineId>('line-101-b');
  const ord101Subtotal = 460 + 50 + 390; // Medium Latte ($5.10) + Butter Croissant ($3.90) = $9.00 (900c)
  const ord101Tax = calculateTaxCents(ord101Subtotal, CAFE_CONFIG.defaultTaxRateBasisPoints); // 72c -> total 972c
  orders.push({
    id: order101Id,
    orderNumber: 101,
    source: 'POS',
    type: 'TAKE_AWAY',
    customerName: 'Arthur Pendelton',
    status: 'CLOSED',
    createdAt: DEMO_BASE_TIMESTAMP - 25 * 60 * 1000,
    sentAt: DEMO_BASE_TIMESTAMP - 24 * 60 * 1000,
    preparingAt: DEMO_BASE_TIMESTAMP - 23 * 60 * 1000,
    readyAt: DEMO_BASE_TIMESTAMP - 19 * 60 * 1000,
    servedAt: DEMO_BASE_TIMESTAMP - 18 * 60 * 1000,
    closedAt: DEMO_BASE_TIMESTAMP - 18 * 60 * 1000,
    notes: '',
    lines: [
      {
        id: line101aId,
        productId: asId<ProductId>('prod-latte'),
        snapshotName: 'Latte',
        artKey: 'latte',
        station: 'BAR',
        qty: 1,
        baseUnitPriceCents: 460,
        unitPriceCents: 510,
        prepSecondsPerUnit: 95,
        selectedOptions: [
          { optionId: asId<ModifierOptionId>('opt-size-medium'), groupCode: 'SIZE', name: 'Medium', priceDeltaCents: 50, prepSecondsDelta: 0 },
          { optionId: asId<ModifierOptionId>('opt-milk-whole'), groupCode: 'MILK', name: 'Whole milk', priceDeltaCents: 0, prepSecondsDelta: 0 },
        ],
        note: '',
        allergyFlag: 'None',
        status: 'SERVED',
      },
      {
        id: line101bId,
        productId: asId<ProductId>('prod-butter-croissant'),
        snapshotName: 'Butter croissant',
        artKey: 'croissant',
        station: 'KITCHEN',
        qty: 1,
        baseUnitPriceCents: 390,
        unitPriceCents: 390,
        prepSecondsPerUnit: 60,
        selectedOptions: [],
        note: 'Warmed',
        allergyFlag: 'None',
        status: 'SERVED',
      },
    ],
  });
  payments.push({
    id: asId<PaymentId>('pay-101'),
    idempotencyKey: 'seed-pay-101',
    orderId: order101Id,
    shiftId: activeShiftId,
    amountCents: ord101Subtotal + ord101Tax, // 972
    tipCents: 128, // $1.28 tip -> $11.00 total
    tenderedCents: 2000, // $20 bill
    changeDueCents: 900, // $9.00 change
    method: 'CASH',
    status: 'COMPLETED',
    createdAt: DEMO_BASE_TIMESTAMP - 24 * 60 * 1000,
  });

  // Order #102: Closed & Served earlier this morning (07:54) — paid by CARD, has 1 PENDING refund
  const order102Id = asId<OrderId>('ord-102');
  const line102aId = asId<OrderLineId>('line-102-a');
  const line102bId = asId<OrderLineId>('line-102-b');
  const ord102Subtotal = 450 + 450; // Flat white (Small $4.50) + Almond croissant ($4.50) = 900c
  const ord102Tax = calculateTaxCents(ord102Subtotal, CAFE_CONFIG.defaultTaxRateBasisPoints); // 72c
  orders.push({
    id: order102Id,
    orderNumber: 102,
    source: 'POS',
    type: 'DINE_IN',
    tableId: asId<TableId>('table-1'),
    customerName: 'Nora K.',
    status: 'CLOSED',
    createdAt: DEMO_BASE_TIMESTAMP - 16 * 60 * 1000,
    sentAt: DEMO_BASE_TIMESTAMP - 15 * 60 * 1000,
    preparingAt: DEMO_BASE_TIMESTAMP - 14 * 60 * 1000,
    readyAt: DEMO_BASE_TIMESTAMP - 10 * 60 * 1000,
    servedAt: DEMO_BASE_TIMESTAMP - 9 * 60 * 1000,
    closedAt: DEMO_BASE_TIMESTAMP - 9 * 60 * 1000,
    notes: '',
    lines: [
      {
        id: line102aId,
        productId: asId<ProductId>('prod-flat-white'),
        snapshotName: 'Flat white',
        artKey: 'flat-white',
        station: 'BAR',
        qty: 1,
        baseUnitPriceCents: 450,
        unitPriceCents: 450,
        prepSecondsPerUnit: 75,
        selectedOptions: [
          { optionId: asId<ModifierOptionId>('opt-size-small'), groupCode: 'SIZE', name: 'Small', priceDeltaCents: 0, prepSecondsDelta: -10 },
          { optionId: asId<ModifierOptionId>('opt-milk-whole'), groupCode: 'MILK', name: 'Whole milk', priceDeltaCents: 0, prepSecondsDelta: 0 },
        ],
        note: '',
        allergyFlag: 'None',
        status: 'SERVED',
      },
      {
        id: line102bId,
        productId: asId<ProductId>('prod-almond-croissant'),
        snapshotName: 'Almond croissant',
        artKey: 'almond-croissant',
        station: 'KITCHEN',
        qty: 1,
        baseUnitPriceCents: 450,
        unitPriceCents: 450,
        prepSecondsPerUnit: 70,
        selectedOptions: [],
        note: '',
        allergyFlag: 'Nut',
        status: 'SERVED',
      },
    ],
  });
  payments.push({
    id: asId<PaymentId>('pay-102'),
    idempotencyKey: 'seed-pay-102',
    orderId: order102Id,
    shiftId: activeShiftId,
    amountCents: ord102Subtotal + ord102Tax, // 972
    tipCents: 150,
    tenderedCents: ord102Subtotal + ord102Tax + 150,
    changeDueCents: 0,
    method: 'CARD',
    status: 'COMPLETED',
    createdAt: DEMO_BASE_TIMESTAMP - 15 * 60 * 1000,
  });
  refunds.push({
    id: asId<RefundId>('ref-102'),
    orderId: order102Id,
    orderNumber: 102,
    shiftId: activeShiftId,
    amountCents: 450,
    reason: 'Quality issue',
    status: 'PENDING',
    paymentMethod: 'CARD',
    requestedBy: asId<StaffId>('staff-cashier-1'),
    createdAt: DEMO_BASE_TIMESTAMP - 5 * 60 * 1000,
  });

  // Order #103: READY for pickup at counter (Take Away, paid by CARD, waiting 2 mins)
  const order103Id = asId<OrderId>('ord-103');
  const line103aId = asId<OrderLineId>('line-103-a');
  const ord103Subtotal = 480; // Cold brew (Small $4.80)
  const ord103Tax = calculateTaxCents(ord103Subtotal, CAFE_CONFIG.defaultTaxRateBasisPoints); // 38c
  orders.push({
    id: order103Id,
    orderNumber: 103,
    source: 'POS',
    type: 'TAKE_AWAY',
    customerName: 'Marcus',
    status: 'READY',
    createdAt: DEMO_BASE_TIMESTAMP - 6 * 60 * 1000,
    sentAt: DEMO_BASE_TIMESTAMP - 6 * 60 * 1000,
    preparingAt: DEMO_BASE_TIMESTAMP - 4 * 60 * 1000,
    readyAt: DEMO_BASE_TIMESTAMP - 2 * 60 * 1000,
    estimatedReadyAt: DEMO_BASE_TIMESTAMP - 2 * 60 * 1000,
    estimatedMinMinutes: 3,
    estimatedMaxMinutes: 5,
    notes: '',
    lines: [
      {
        id: line103aId,
        productId: asId<ProductId>('prod-cold-brew'),
        snapshotName: 'Cold brew',
        artKey: 'cold-brew',
        station: 'BAR',
        qty: 1,
        baseUnitPriceCents: 480,
        unitPriceCents: 480,
        prepSecondsPerUnit: 50,
        selectedOptions: [
          { optionId: asId<ModifierOptionId>('opt-size-small'), groupCode: 'SIZE', name: 'Small', priceDeltaCents: 0, prepSecondsDelta: -10 },
        ],
        note: 'Light ice',
        allergyFlag: 'None',
        status: 'READY',
      },
    ],
  });
  tickets.push({
    id: asId<TicketId>('tkt-103-bar'),
    orderId: order103Id,
    orderNumber: 103,
    station: 'BAR',
    lineIds: [line103aId],
    status: 'DONE',
    createdAt: DEMO_BASE_TIMESTAMP - 6 * 60 * 1000,
    startedAt: DEMO_BASE_TIMESTAMP - 4 * 60 * 1000,
    doneAt: DEMO_BASE_TIMESTAMP - 2 * 60 * 1000,
    modifiedFlag: false,
  });
  payments.push({
    id: asId<PaymentId>('pay-103'),
    idempotencyKey: 'seed-pay-103',
    orderId: order103Id,
    shiftId: activeShiftId,
    amountCents: ord103Subtotal + ord103Tax, // 518
    tipCents: 100,
    tenderedCents: 618,
    changeDueCents: 0,
    method: 'CARD',
    status: 'COMPLETED',
    createdAt: DEMO_BASE_TIMESTAMP - 6 * 60 * 1000,
  });

  // Order #104: Mid-flight PREPARING on BAR & KITCHEN (Table 3 POS open tab, unpaid)
  const order104Id = asId<OrderId>('ord-104');
  const line104aId = asId<OrderLineId>('line-104-a');
  const line104bId = asId<OrderLineId>('line-104-b');
  orders.push({
    id: order104Id,
    orderNumber: 104,
    source: 'POS',
    type: 'DINE_IN',
    tableId: asId<TableId>('table-3'),
    customerName: 'Table 3 Tab',
    status: 'PREPARING',
    createdAt: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000,
    sentAt: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000,
    preparingAt: DEMO_BASE_TIMESTAMP - 1 * 60 * 1000,
    estimatedReadyAt: DEMO_BASE_TIMESTAMP + 4 * 60 * 1000,
    estimatedMinMinutes: 4,
    estimatedMaxMinutes: 6,
    notes: 'Sparkling water on arrival',
    lines: [
      {
        id: line104aId,
        productId: asId<ProductId>('prod-cappuccino'),
        snapshotName: 'Cappuccino',
        artKey: 'cappuccino',
        station: 'BAR',
        qty: 2,
        baseUnitPriceCents: 440,
        unitPriceCents: 490,
        prepSecondsPerUnit: 90,
        selectedOptions: [
          { optionId: asId<ModifierOptionId>('opt-size-medium'), groupCode: 'SIZE', name: 'Medium', priceDeltaCents: 50, prepSecondsDelta: 0 },
          { optionId: asId<ModifierOptionId>('opt-milk-whole'), groupCode: 'MILK', name: 'Whole milk', priceDeltaCents: 0, prepSecondsDelta: 0 },
        ],
        note: 'Extra dry foam',
        allergyFlag: 'None',
        status: 'PREPARING',
      },
      {
        id: line104bId,
        productId: asId<ProductId>('prod-cheese-toastie'),
        snapshotName: 'Cheese toastie',
        artKey: 'toastie',
        station: 'KITCHEN',
        qty: 1,
        baseUnitPriceCents: 680,
        unitPriceCents: 680,
        prepSecondsPerUnit: 180,
        selectedOptions: [],
        note: 'Cut in half',
        allergyFlag: 'Gluten',
        status: 'SENT',
      },
    ],
  });
  tickets.push(
    {
      id: asId<TicketId>('tkt-104-bar'),
      orderId: order104Id,
      orderNumber: 104,
      station: 'BAR',
      lineIds: [line104aId],
      status: 'IN_PROGRESS',
      createdAt: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000,
      startedAt: DEMO_BASE_TIMESTAMP - 60 * 1000,
      modifiedFlag: false,
    },
    {
      id: asId<TicketId>('tkt-104-kitchen'),
      orderId: order104Id,
      orderNumber: 104,
      station: 'KITCHEN',
      lineIds: [line104bId],
      status: 'NEW',
      createdAt: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000,
      modifiedFlag: false,
    }
  );

  // Order #105: Customer QR order ALSO at Table 3 (SENT, unpaid) -> ready to demonstrate table order merge!
  const order105Id = asId<OrderId>('ord-105');
  const line105aId = asId<OrderLineId>('line-105-a');
  orders.push({
    id: order105Id,
    orderNumber: 105,
    source: 'QR',
    type: 'DINE_IN',
    tableId: asId<TableId>('table-3'),
    customerName: 'Guest at Table 3 (QR)',
    status: 'SENT',
    createdAt: DEMO_BASE_TIMESTAMP - 90 * 1000,
    sentAt: DEMO_BASE_TIMESTAMP - 90 * 1000,
    estimatedReadyAt: DEMO_BASE_TIMESTAMP + 5 * 60 * 1000,
    estimatedMinMinutes: 5,
    estimatedMaxMinutes: 7,
    notes: 'Ordered via Table 3 QR',
    lines: [
      {
        id: line105aId,
        productId: asId<ProductId>('prod-matcha-latte'),
        snapshotName: 'Matcha latte',
        artKey: 'matcha-latte',
        station: 'BAR',
        qty: 1,
        baseUnitPriceCents: 520,
        unitPriceCents: 570,
        prepSecondsPerUnit: 115,
        selectedOptions: [
          { optionId: asId<ModifierOptionId>('opt-size-medium'), groupCode: 'SIZE', name: 'Medium', priceDeltaCents: 50, prepSecondsDelta: 0 },
          { optionId: asId<ModifierOptionId>('opt-milk-almond'), groupCode: 'MILK', name: 'Almond milk', priceDeltaCents: 60, prepSecondsDelta: 5 },
        ],
        note: '',
        allergyFlag: 'Dairy',
        status: 'SENT',
      },
    ],
  });
  tickets.push({
    id: asId<TicketId>('tkt-105-bar'),
    orderId: order105Id,
    orderNumber: 105,
    station: 'BAR',
    lineIds: [line105aId],
    status: 'NEW',
    createdAt: DEMO_BASE_TIMESTAMP - 90 * 1000,
    modifiedFlag: false,
  });

  // Order #106: Customer QR order at Table 6 (SENT, paid by WALLET)
  const order106Id = asId<OrderId>('ord-106');
  const line106aId = asId<OrderLineId>('line-106-a');
  const ord106Subtotal = 410; // Cortado
  const ord106Tax = calculateTaxCents(ord106Subtotal, CAFE_CONFIG.defaultTaxRateBasisPoints); // 33c
  orders.push({
    id: order106Id,
    orderNumber: 106,
    source: 'QR',
    type: 'DINE_IN',
    tableId: asId<TableId>('table-6'),
    customerName: 'Samira (QR)',
    status: 'SENT',
    createdAt: DEMO_BASE_TIMESTAMP - 45 * 1000,
    sentAt: DEMO_BASE_TIMESTAMP - 45 * 1000,
    estimatedReadyAt: DEMO_BASE_TIMESTAMP + 6 * 60 * 1000,
    estimatedMinMinutes: 5,
    estimatedMaxMinutes: 7,
    notes: '',
    lines: [
      {
        id: line106aId,
        productId: asId<ProductId>('prod-cortado'),
        snapshotName: 'Cortado',
        artKey: 'cortado',
        station: 'BAR',
        qty: 1,
        baseUnitPriceCents: 410,
        unitPriceCents: 410,
        prepSecondsPerUnit: 70,
        selectedOptions: [
          { optionId: asId<ModifierOptionId>('opt-milk-whole'), groupCode: 'MILK', name: 'Whole milk', priceDeltaCents: 0, prepSecondsDelta: 0 },
        ],
        note: '',
        allergyFlag: 'None',
        status: 'SENT',
      },
    ],
  });
  tickets.push({
    id: asId<TicketId>('tkt-106-bar'),
    orderId: order106Id,
    orderNumber: 106,
    station: 'BAR',
    lineIds: [line106aId],
    status: 'NEW',
    createdAt: DEMO_BASE_TIMESTAMP - 45 * 1000,
    modifiedFlag: false,
  });
  payments.push({
    id: asId<PaymentId>('pay-106'),
    idempotencyKey: 'seed-pay-106',
    orderId: order106Id,
    shiftId: activeShiftId,
    amountCents: ord106Subtotal + ord106Tax, // 443
    tipCents: 80,
    tenderedCents: 523,
    changeDueCents: 0,
    method: 'WALLET',
    status: 'COMPLETED',
    createdAt: DEMO_BASE_TIMESTAMP - 45 * 1000,
  });

  // Record StockMovements for Orders 101..106 and compute initialIngredientsBaseline so that:
  // initialBaseline[id].onHand + sum(movements for id) === ingredients[id].onHand!
  const seedMovementsSpec: {
    orderId: OrderId;
    lineId: OrderLineId;
    ingredientId: IngredientId;
    delta: number;
    createdAt: number;
    note: string;
  }[] = [
    // Order 101
    { orderId: order101Id, lineId: line101aId, ingredientId: asId<IngredientId>('ing-espresso-beans'), delta: -18, createdAt: DEMO_BASE_TIMESTAMP - 24 * 60 * 1000, note: 'Order #101 · 1x Latte' },
    { orderId: order101Id, lineId: line101aId, ingredientId: asId<IngredientId>('ing-whole-milk'), delta: -220, createdAt: DEMO_BASE_TIMESTAMP - 24 * 60 * 1000, note: 'Order #101 · 1x Latte' },
    { orderId: order101Id, lineId: line101bId, ingredientId: asId<IngredientId>('ing-butter-croissant'), delta: -1, createdAt: DEMO_BASE_TIMESTAMP - 24 * 60 * 1000, note: 'Order #101 · 1x Butter croissant' },
    // Order 102
    { orderId: order102Id, lineId: line102aId, ingredientId: asId<IngredientId>('ing-espresso-beans'), delta: -16, createdAt: DEMO_BASE_TIMESTAMP - 15 * 60 * 1000, note: 'Order #102 · 1x Flat white' },
    { orderId: order102Id, lineId: line102aId, ingredientId: asId<IngredientId>('ing-whole-milk'), delta: -144, createdAt: DEMO_BASE_TIMESTAMP - 15 * 60 * 1000, note: 'Order #102 · 1x Flat white' },
    { orderId: order102Id, lineId: line102bId, ingredientId: asId<IngredientId>('ing-almond-croissant'), delta: -1, createdAt: DEMO_BASE_TIMESTAMP - 15 * 60 * 1000, note: 'Order #102 · 1x Almond croissant' },
    // Order 103
    { orderId: order103Id, lineId: line103aId, ingredientId: asId<IngredientId>('ing-cold-brew-conc'), delta: -144, createdAt: DEMO_BASE_TIMESTAMP - 6 * 60 * 1000, note: 'Order #103 · 1x Cold brew' },
    // Order 104
    { orderId: order104Id, lineId: line104aId, ingredientId: asId<IngredientId>('ing-espresso-beans'), delta: -36, createdAt: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000, note: 'Order #104 · 2x Cappuccino' },
    { orderId: order104Id, lineId: line104aId, ingredientId: asId<IngredientId>('ing-whole-milk'), delta: -360, createdAt: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000, note: 'Order #104 · 2x Cappuccino' },
    { orderId: order104Id, lineId: line104bId, ingredientId: asId<IngredientId>('ing-bakery-savory'), delta: -1, createdAt: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000, note: 'Order #104 · 1x Cheese toastie' },
    // Order 105
    { orderId: order105Id, lineId: line105aId, ingredientId: asId<IngredientId>('ing-matcha-powder'), delta: -6, createdAt: DEMO_BASE_TIMESTAMP - 90 * 1000, note: 'Order #105 · 1x Matcha latte' },
    { orderId: order105Id, lineId: line105aId, ingredientId: asId<IngredientId>('ing-almond-milk'), delta: -220, createdAt: DEMO_BASE_TIMESTAMP - 90 * 1000, note: 'Order #105 · 1x Matcha latte' },
    // Order 106
    { orderId: order106Id, lineId: line106aId, ingredientId: asId<IngredientId>('ing-espresso-beans'), delta: -18, createdAt: DEMO_BASE_TIMESTAMP - 45 * 1000, note: 'Order #106 · 1x Cortado' },
    { orderId: order106Id, lineId: line106aId, ingredientId: asId<IngredientId>('ing-whole-milk'), delta: -110, createdAt: DEMO_BASE_TIMESTAMP - 45 * 1000, note: 'Order #106 · 1x Cortado' },
  ];

  seedMovementsSpec.forEach((m, idx) => {
    stockMovements.push({
      id: asId<StockMovementId>(`mov-seed-${idx + 1}`),
      ingredientId: m.ingredientId,
      delta: m.delta,
      reason: 'SALE',
      orderId: m.orderId,
      lineId: m.lineId,
      createdAt: m.createdAt,
      note: m.note,
    });
  });

  const ingredients: Record<string, Ingredient> = {};
  const initialIngredientsBaseline: Record<string, Ingredient> = {};

  for (const ing of targetIngredientsList) {
    ingredients[ing.id] = { ...ing };
    const totalMoved = stockMovements
      .filter((m) => m.ingredientId === ing.id)
      .reduce((s, m) => s + m.delta, 0);
    // Baseline before today's movements:
    initialIngredientsBaseline[ing.id] = {
      ...ing,
      onHand: ing.onHand - totalMoved,
    };
  }

  // Compute exact expected cash for active shift:
  // Opening float: 25000 ($250.00) + cash payment 101 (972 principal + 128 tip = 1100) = 26100 ($261.00)
  const shifts: Shift[] = [
    {
      id: activeShiftId,
      staffId: asId<StaffId>('staff-cashier-1'),
      openedAt: shiftOpenedAt,
      openingFloatCents: 25000,
      openingDenominations: {
        bills100: 0,
        bills50: 1,
        bills20: 6,
        bills10: 4,
        bills5: 6,
        bills1: 10,
        coins25: 0,
        coins10: 0,
        coins5: 0,
        coins1: 0,
      },
      expectedCashCents: 26100,
    },
  ];

  // Seed Deliveries
  const deliveries: (Delivery & { idempotencyKey?: string })[] = [
    {
      id: asId<DeliveryId>('del-seed-1'),
      idempotencyKey: 'seed-del-1',
      supplier: 'Olympic Dairy & Oat Co.',
      receivedAt: DEMO_BASE_TIMESTAMP - oneDayMs,
      lines: [
        { ingredientId: asId<IngredientId>('ing-whole-milk'), quantity: 24000, costPerUnitCents: 1 },
        { ingredientId: asId<IngredientId>('ing-oat-milk'), quantity: 6000, costPerUnitCents: 1 },
      ],
    },
  ];

  const deliveryDrafts: DeliveryDraft[] = [];

  // Seed Audit Log (Phase 5 Activity ledger)
  const auditLog: AuditLogEntry[] = [
    {
      id: asId<AuditLogId>('aud-seed-1'),
      timestamp: DEMO_BASE_TIMESTAMP - oneDayMs,
      actorStaffId: asId<StaffId>('staff-manager-1'),
      actorName: 'Clara Solis',
      actorRole: 'MANAGER',
      actionType: 'DELIVERY_RECEIVED',
      targetLabel: 'Olympic Dairy & Oat Co.',
      beforeValue: 'Whole milk 1,800 ml · Oat milk 440 ml',
      afterValue: 'Whole milk 25,800 ml · Oat milk 6,440 ml',
      note: 'Morning dairy & oat delivery verified',
    },
    {
      id: asId<AuditLogId>('aud-seed-2'),
      timestamp: DEMO_BASE_TIMESTAMP - 18 * 3600 * 1000,
      actorStaffId: asId<StaffId>('staff-manager-1'),
      actorName: 'Clara Solis',
      actorRole: 'MANAGER',
      actionType: 'PRICE_CHANGE',
      targetLabel: 'Matcha latte',
      beforeValue: '$5.00',
      afterValue: '$5.20',
      note: 'Updated ceremonial matcha base price for spring harvest',
    },
    {
      id: asId<AuditLogId>('aud-seed-3'),
      timestamp: DEMO_BASE_TIMESTAMP - 12 * 3600 * 1000,
      actorStaffId: asId<StaffId>('staff-manager-2'),
      actorName: 'Devon Brooks',
      actorRole: 'MANAGER',
      actionType: 'STOCK_COUNT',
      targetLabel: 'Laminated butter croissant',
      beforeValue: 'Expected: 30 pcs',
      afterValue: 'Counted: 29 pcs (−1 pcs)',
      note: 'End-of-day pastry count reconciliation',
    },
  ];

  // Seed Notifications
  const notifications: Notification[] = [
    {
      id: asId<NotificationId>('notif-seed-oat-low'),
      targetRole: 'ALL',
      title: 'Oat milk is running low',
      body: '660 ml on hand (3 medium servings left before auto-pause).',
      severity: 'warn',
      createdAt: DEMO_BASE_TIMESTAMP - 10 * 60 * 1000,
      read: false,
      ingredientId: asId<IngredientId>('ing-oat-milk'),
    },
    {
      id: asId<NotificationId>('notif-seed-ready-103'),
      targetRole: 'CASHIER',
      title: 'Order #103 is Ready for pickup',
      body: 'Marcus · 1x Cold brew waiting at handoff counter.',
      severity: 'ok',
      createdAt: DEMO_BASE_TIMESTAMP - 2 * 60 * 1000,
      read: false,
      orderId: order103Id,
    },
    {
      id: asId<NotificationId>('notif-seed-refund-102'),
      targetRole: 'MANAGER',
      title: 'Pending refund approval ($4.50)',
      body: 'Order #102 · Almond croissant · Quality issue.',
      severity: 'warn',
      createdAt: DEMO_BASE_TIMESTAMP - 5 * 60 * 1000,
      read: false,
      orderId: order102Id,
    },
  ];

  // Seed Events for the "Seen on other screens" cross-surface feed
  const events: DomainEvent[] = [
    {
      id: asId<DomainEventId>('evt-seed-1'),
      type: 'ShiftOpened',
      timestamp: shiftOpenedAt,
      summary: 'Maya Lin opened morning shift with $250.00 float',
      surfaceOrigin: 'POS',
      crossSurfaceEffect: 'POS unlocked · Manager overview tracking live shift totals',
      shiftId: activeShiftId,
    },
    {
      id: asId<DomainEventId>('evt-seed-2'),
      type: 'OrderSent',
      timestamp: DEMO_BASE_TIMESTAMP - 3 * 60 * 1000,
      summary: 'Order #104 sent for Table 3 (2x Cappuccino, 1x Cheese toastie)',
      surfaceOrigin: 'POS',
      crossSurfaceEffect: 'Created BAR & KITCHEN tickets · Wait estimate updated to 4–6 min',
      orderId: order104Id,
    },
    {
      id: asId<DomainEventId>('evt-seed-3'),
      type: 'TicketCompleted',
      timestamp: DEMO_BASE_TIMESTAMP - 2 * 60 * 1000,
      summary: 'Barista Mateo completed Order #103 (Cold brew)',
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: 'Order #103 highlighted on POS Ready tab · Customer tracker marked Ready',
      orderId: order103Id,
      ticketId: asId<TicketId>('tkt-103-bar'),
    },
    {
      id: asId<DomainEventId>('evt-seed-4'),
      type: 'OrderSent',
      timestamp: DEMO_BASE_TIMESTAMP - 90 * 1000,
      summary: 'Guest at Table 3 placed QR Order #105 (1x Matcha latte)',
      surfaceOrigin: 'CUSTOMER',
      crossSurfaceEffect: 'BAR ticket added · POS offers one-tap merge with Table 3 check #104',
      orderId: order105Id,
    },
  ];

  // Update historical product counts with today's 6 orders
  for (const ord of orders) {
    for (const line of ord.lines) {
      historicalProductCounts[line.productId] =
        (historicalProductCounts[line.productId] || 0) + line.qty;
    }
  }

  return {
    config: {
      ...CAFE_CONFIG,
      waitEngine: { ...CAFE_CONFIG.waitEngine },
      rushEngine: { ...CAFE_CONFIG.rushEngine },
      ticketPriority: { ...CAFE_CONFIG.ticketPriority },
      customerQr: { ...CAFE_CONFIG.customerQr },
      tipPresetsPercent: [...CAFE_CONFIG.tipPresetsPercent],
      weekdayHours: { ...CAFE_CONFIG.weekdayHours },
    },
    now: DEMO_BASE_TIMESTAMP,
    playbackSpeed: 1,
    session: {
      role: 'CASHIER',
      staffId: asId<StaffId>('staff-cashier-1'),
    },
    categories,
    products,
    modifierGroups,
    modifierOptions,
    productModifierLinks,
    ingredients,
    initialIngredientsBaseline,
    recipes,
    tables,
    zones,
    staff,
    weeklyRoster,
    shifts,
    activeShiftId,
    orders,
    activePosOrderId: null,
    drafts: [],
    tickets,
    payments,
    refunds,
    stockMovements,
    deliveries,
    deliveryDrafts,
    auditLog,
    notifications,
    events,
    historicalDailyBuckets,
    historicalProductCounts,
    totalHistoricalOrderCount: totalHistoricalOrderCount + orders.length,
    nextOrderNumber: 107,
    activeJourneyId: null,
    activeJourneyStepIndex: 0,
    kdsCompactMode: false,
    kdsManualCompactOverride: undefined,
    kdsSoundEnabled: false,
    dismissedPauseProductIds: [],
    lastRushLevel: 'NORMAL',
    guestSession: {
      sessionId: 'guest-device-seed-1',
      mode: 'TABLE',
      tableId: asId<TableId>('table-7'),
      qrToken: 'alba-t7',
      customerName: '',
      customerPhone: '',
      hasAnsweredAllergy: false,
      allergyFlag: 'None',
      allergyOtherText: '',
      excludedAllergens: [],
      cartLines: [],
      selectedPickupSlotId: 'ASAP',
      paymentChoice: 'PAY_AT_COUNTER',
      paymentMethod: 'CARD',
      tipMode: '0',
      customTipCents: 0,
      simulateDecline: false,
      sessionOrderIds: [order105Id],
      staffRequestLastSentAtByTable: {},
    },
  };
}
