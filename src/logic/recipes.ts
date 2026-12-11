import { CAFE_CONFIG } from '../domain/config';
import {
  AvailabilityStatus,
  Cents,
  DrinkSizeName,
  Ingredient,
  IngredientId,
  IngredientUnit,
  ModifierOption,
  ModifierOptionId,
  Product,
  ProductId,
  ProductModifierLink,
  Recipe,
  RecipeLine,
  StockMovement,
} from '../domain/types';
import {
  availability,
  optionAvailability,
  resolveUnitRecipeRequirements,
} from './inventory';

/**
 * Phase 5 Pure Recipe Cost, Margin, Unit Conversion, Days-of-Cover,
 * and "What Breaks If..." Impact Engine.
 */

export interface UnitConversionResult {
  ok: boolean;
  convertedQty: number;
  convertedQuantity: number;
  targetUnit: IngredientUnit;
  error?: string;
}

/**
 * Converts a recipe line quantity from an input unit (`ml`, `L`, `g`, `kg`, `pcs`)
 * into the target ingredient's canonical Phase 1 unit (`ml | g | pcs`).
 * Accepts either an Ingredient object or an IngredientUnit string as the target.
 */
export function convertRecipeUnit(
  quantity: number,
  inputUnit: string | undefined,
  ingredientOrUnit: Ingredient | IngredientUnit
): UnitConversionResult {
  const targetUnit: IngredientUnit =
    typeof ingredientOrUnit === 'string'
      ? ingredientOrUnit
      : ingredientOrUnit.unit;
  const label =
    typeof ingredientOrUnit === 'string'
      ? targetUnit
      : ingredientOrUnit.name;
  const rawUnit = (inputUnit || targetUnit).trim().toLowerCase();

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return {
      ok: false,
      convertedQty: 0,
      convertedQuantity: 0,
      targetUnit,
      error: `Quantity for ${label} must be greater than 0 ${targetUnit}.`,
    };
  }

  if (targetUnit === 'ml') {
    if (
      rawUnit === 'ml' ||
      rawUnit === 'milliliter' ||
      rawUnit === 'milliliters'
    ) {
      const val = Math.round(quantity);
      return {
        ok: true,
        convertedQty: val,
        convertedQuantity: val,
        targetUnit,
      };
    }
    if (rawUnit === 'l' || rawUnit === 'liter' || rawUnit === 'liters') {
      const val = Math.round(quantity * 1000);
      return {
        ok: true,
        convertedQty: val,
        convertedQuantity: val,
        targetUnit,
      };
    }
    if (rawUnit === 'cl') {
      const val = Math.round(quantity * 10);
      return {
        ok: true,
        convertedQty: val,
        convertedQuantity: val,
        targetUnit,
      };
    }
    return {
      ok: false,
      convertedQty: 0,
      convertedQuantity: 0,
      targetUnit,
      error: `Unit mismatch for ${label}: expected volume (ml or L), got "${inputUnit}". Convert to ml or L.`,
    };
  }

  if (targetUnit === 'g') {
    if (rawUnit === 'g' || rawUnit === 'gram' || rawUnit === 'grams') {
      const val = Math.round(quantity);
      return {
        ok: true,
        convertedQty: val,
        convertedQuantity: val,
        targetUnit,
      };
    }
    if (rawUnit === 'kg' || rawUnit === 'kilogram' || rawUnit === 'kilograms') {
      const val = Math.round(quantity * 1000);
      return {
        ok: true,
        convertedQty: val,
        convertedQuantity: val,
        targetUnit,
      };
    }
    return {
      ok: false,
      convertedQty: 0,
      convertedQuantity: 0,
      targetUnit,
      error: `Unit mismatch for ${label}: expected weight (g or kg), got "${inputUnit}". Convert to g or kg.`,
    };
  }

  // targetUnit === 'pcs'
  if (
    rawUnit === 'pcs' ||
    rawUnit === 'pc' ||
    rawUnit === 'piece' ||
    rawUnit === 'pieces' ||
    rawUnit === 'unit' ||
    rawUnit === 'units'
  ) {
    const val = Math.round(quantity);
    return {
      ok: true,
      convertedQty: val,
      convertedQuantity: val,
      targetUnit,
    };
  }

  return {
    ok: false,
    convertedQty: 0,
    convertedQuantity: 0,
    targetUnit,
    error: `Unit mismatch for ${label}: expected count (pcs), got "${inputUnit}". Enter quantity in pcs.`,
  };
}

export interface RecipeValidationResult {
  valid: boolean;
  normalizedLines: RecipeLine[];
  error?: string;
  errors: string[];
  warnings: string[];
}

/**
 * Validates a recipe's ingredient lines.
 * Supports both:
 *   validateRecipeLines(lines, ingredientsById)
 * and:
 *   validateRecipeLines(product, lines, ingredientsById)
 */
export function validateRecipeLines(
  productOrLines:
    | Product
    | { ingredientId: IngredientId; quantity: number; unit?: string }[],
  linesOrIngredients:
    | { ingredientId: IngredientId; quantity: number; unit?: string }[]
    | Record<string, Ingredient>,
  maybeIngredientsById?: Record<string, Ingredient>
): RecipeValidationResult {
  const isTwoArg = Array.isArray(productOrLines);
  const product = isTwoArg ? undefined : (productOrLines as Product);
  const lines = isTwoArg
    ? (productOrLines as {
        ingredientId: IngredientId;
        quantity: number;
        unit?: string;
      }[])
    : (linesOrIngredients as {
        ingredientId: IngredientId;
        quantity: number;
        unit?: string;
      }[]);
  const ingredientsById = isTwoArg
    ? (linesOrIngredients as Record<string, Ingredient>)
    : (maybeIngredientsById as Record<string, Ingredient>);

  const errors: string[] = [];
  const warnings: string[] = [];
  const normalizedLines: RecipeLine[] = [];

  if (!lines || lines.length === 0) {
    if (!product || product.station !== 'NONE') {
      errors.push(
        `Recipe requires at least one ingredient so stock depletion and availability stay accurate.`
      );
    } else {
      warnings.push(`${product.name} has no recipe lines configured.`);
    }
  }

  const seenIngredients = new Set<string>();

  for (const line of lines || []) {
    const ing = ingredientsById[line.ingredientId];
    if (!ing) {
      errors.push(
        `Ingredient "${line.ingredientId}" does not exist. Choose an active ingredient.`
      );
      continue;
    }
    if (ing.isArchived || ing.isActive === false) {
      errors.push(
        `${ing.name} is archived or inactive. Replace it with an active ingredient before saving.`
      );
      continue;
    }
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      errors.push(
        `${ing.name} quantity must be a positive number (currently ${line.quantity}).`
      );
      continue;
    }

    const conv = convertRecipeUnit(line.quantity, line.unit, ing);
    if (!conv.ok) {
      errors.push(conv.error || `Invalid unit for ${ing.name}.`);
      continue;
    }

    if (seenIngredients.has(ing.id)) {
      errors.push(
        `Duplicate ingredient line for ${ing.name}. Combine into a single recipe line.`
      );
    } else {
      seenIngredients.add(ing.id);
      normalizedLines.push({
        ingredientId: ing.id,
        quantity: conv.convertedQuantity,
      });
    }
  }

  return {
    valid: errors.length === 0,
    normalizedLines,
    error: errors[0],
    errors,
    warnings,
  };
}

export interface SizeRecipeCostRow {
  size: DrinkSizeName;
  priceCents: Cents;
  sellPriceCents: Cents;
  costCents: Cents;
  marginCents: Cents;
  marginPercent: number;
  servingsPossible: number;
  limitingIngredientId?: IngredientId;
  limitingIngredientName?: string;
  availabilityStatus: AvailabilityStatus;
  ingredientBreakdown: {
    ingredientId: IngredientId;
    ingredientName: string;
    quantity: number;
    unit: IngredientUnit;
    lineCostCents: Cents;
  }[];
}

export interface OptionRecipeCostRow {
  optionId: string;
  optionName: string;
  groupCode: string;
  size: DrinkSizeName;
  priceWithOptionCents: Cents;
  sellPriceCents: Cents;
  costWithOptionCents: Cents;
  costCents: Cents;
  marginCents: Cents;
  marginPercent: number;
  servingsPossible: number;
  limitingIngredientName?: string;
}

export interface RecipeMatrixCell {
  size: DrinkSizeName;
  milkOptionId: ModifierOptionId | 'DEFAULT';
  milkOptionName: string;
  priceCents: Cents;
  costCents: Cents;
  marginCents: Cents;
  marginPercent: number;
  servingsPossible: number;
  limitingIngredientName?: string;
}

export interface ProductRecipeCostTable {
  productId: string;
  productName: string;
  defaultSizeRow: SizeRecipeCostRow;
  sizeRows: SizeRecipeCostRow[];
  sizeBreakdowns: SizeRecipeCostRow[];
  optionRows: OptionRecipeCostRow[];
  milkVariations: OptionRecipeCostRow[];
  cells: RecipeMatrixCell[];
  baseMediumCostCents: Cents;
  baseMediumMarginPercent: number;
  hasMissingRequiredIngredients: boolean;
  validationWarnings: string[];
}

export function calculateProductRecipeCostTable(
  product: Product,
  recipes: Recipe[],
  thirdArg: Record<string, Ingredient> | ModifierOption[],
  fourthArg: ModifierOption[] | ProductModifierLink[],
  fifthArg: ProductModifierLink[] | Record<string, Ingredient>,
  lowThreshold: number = CAFE_CONFIG.lowStockServingThreshold
): ProductRecipeCostTable {
  const isThirdIngredients = !Array.isArray(thirdArg);
  const ingredientsById = (
    isThirdIngredients ? thirdArg : fifthArg
  ) as Record<string, Ingredient>;
  const modifierOptions = (
    isThirdIngredients ? fourthArg : thirdArg
  ) as ModifierOption[];
  const productModifierLinks = (
    isThirdIngredients ? fifthArg : fourthArg
  ) as ProductModifierLink[];

  const linkedGroupIds = new Set(
    (productModifierLinks || [])
      .filter((l) => l.productId === product.id)
      .map((l) => l.groupId)
  );
  const linkedOptions = (modifierOptions || []).filter((o) =>
    linkedGroupIds.has(o.groupId)
  );
  const sizeOptions = linkedOptions.filter((o) => o.groupCode === 'SIZE');
  const milkOptions = linkedOptions.filter((o) => o.groupCode === 'MILK');

  const sizes: DrinkSizeName[] =
    sizeOptions.length > 0 ? ['Small', 'Medium', 'Large'] : ['Standard'];

  const sizeRows: SizeRecipeCostRow[] = sizes.map((size) => {
    const matchingSizeOpt = sizeOptions.find((o) => o.name === size);
    const selectedOpts = matchingSizeOpt ? [matchingSizeOpt] : [];
    const reqs = resolveUnitRecipeRequirements(
      product,
      size,
      selectedOpts,
      recipes,
      ingredientsById
    );
    const avail = availability(
      product,
      size,
      selectedOpts,
      ingredientsById,
      recipes,
      lowThreshold
    );

    const ingredientBreakdown = reqs.map((req) => {
      const ing = ingredientsById[req.ingredientId];
      const unitCost = ing ? ing.costPerUnitCents : 0;
      return {
        ingredientId: req.ingredientId,
        ingredientName: ing?.name || req.ingredientId,
        quantity: req.quantity,
        unit: ing?.unit || ('g' as IngredientUnit),
        lineCostCents: Math.round(req.quantity * unitCost),
      };
    });

// explain:start recipe-cost-and-margin
    const costCents = ingredientBreakdown.reduce(
      (sum, row) => sum + row.lineCostCents,
      0
    );
    const priceCents =
      product.basePriceCents + (matchingSizeOpt?.priceDeltaCents || 0);
    const marginCents = priceCents - costCents;
    const marginPercent =
      priceCents > 0 ? Math.round((marginCents / priceCents) * 100) : 0;

    return {
      size,
      priceCents,
      sellPriceCents: priceCents,
      costCents,
      marginCents,
      marginPercent,
      servingsPossible: avail.servingsRemaining,
// explain:end recipe-cost-and-margin
      limitingIngredientId: avail.limitingIngredientId,
      limitingIngredientName: avail.limitingIngredientName,
      availabilityStatus: avail.status,
      ingredientBreakdown,
    };
  });

  const defaultSizeRow =
    sizeRows.find((r) => r.size === 'Medium') || sizeRows[0];

  const baseSizeForOptions: DrinkSizeName =
    sizeOptions.length > 0 ? 'Medium' : 'Standard';
  const baseSizeOpt = sizeOptions.find((o) => o.name === baseSizeForOptions);

  const nonSizeOptions = linkedOptions.filter(
    (o) =>
      o.groupCode !== 'SIZE' && (o.recipeDelta || o.priceDeltaCents !== 0)
  );

  const optionRows: OptionRecipeCostRow[] = nonSizeOptions.map((opt) => {
    const selected = baseSizeOpt ? [baseSizeOpt, opt] : [opt];
    const reqs = resolveUnitRecipeRequirements(
      product,
      baseSizeForOptions,
      selected,
      recipes,
      ingredientsById
    );
    const avail = availability(
      product,
      baseSizeForOptions,
      selected,
      ingredientsById,
      recipes,
      lowThreshold
    );

    const costWithOptionCents = reqs.reduce((sum, req) => {
      const ing = ingredientsById[req.ingredientId];
      return sum + Math.round(req.quantity * (ing?.costPerUnitCents || 0));
    }, 0);

    const priceWithOptionCents =
      product.basePriceCents +
      (baseSizeOpt?.priceDeltaCents || 0) +
      opt.priceDeltaCents;
    const marginCents = priceWithOptionCents - costWithOptionCents;
    const marginPercent =
      priceWithOptionCents > 0
        ? Math.round((marginCents / priceWithOptionCents) * 100)
        : 0;

    return {
      optionId: opt.id,
      optionName: opt.name,
      groupCode: opt.groupCode,
      size: baseSizeForOptions,
      priceWithOptionCents,
      sellPriceCents: priceWithOptionCents,
      costWithOptionCents,
      costCents: costWithOptionCents,
      marginCents,
      marginPercent,
      servingsPossible: avail.servingsRemaining,
      limitingIngredientName: avail.limitingIngredientName,
    };
  });

  // Build full Size x Milk cells matrix
  const cells: RecipeMatrixCell[] = [];
  for (const size of sizes) {
    const matchingSizeOpt = sizeOptions.find((o) => o.name === size);
    const milkVariants: Array<{
      id: ModifierOptionId | 'DEFAULT';
      name: string;
      opt?: ModifierOption;
    }> =
      milkOptions.length > 0
        ? milkOptions.map((m) => ({ id: m.id, name: m.name, opt: m }))
        : [{ id: 'DEFAULT', name: 'Standard' }];

    for (const mv of milkVariants) {
      const selected = [
        ...(matchingSizeOpt ? [matchingSizeOpt] : []),
        ...(mv.opt ? [mv.opt] : []),
      ];
      const reqs = resolveUnitRecipeRequirements(
        product,
        size,
        selected,
        recipes,
        ingredientsById
      );
      const avail = availability(
        product,
        size,
        selected,
        ingredientsById,
        recipes,
        lowThreshold
      );
      const costCents = reqs.reduce((sum, req) => {
        const ing = ingredientsById[req.ingredientId];
        return sum + Math.round(req.quantity * (ing?.costPerUnitCents || 0));
      }, 0);
      const priceCents =
        product.basePriceCents +
        (matchingSizeOpt?.priceDeltaCents || 0) +
        (mv.opt?.priceDeltaCents || 0);
      const marginCents = priceCents - costCents;
      const marginPercent =
        priceCents > 0 ? Math.round((marginCents / priceCents) * 100) : 0;

      cells.push({
        size,
        milkOptionId: mv.id,
        milkOptionName: mv.name,
        priceCents,
        costCents,
        marginCents,
        marginPercent,
        servingsPossible: avail.servingsRemaining,
        limitingIngredientName: avail.limitingIngredientName,
      });
    }
  }

  const productRecipes = recipes.filter((r) => r.productId === product.id);
  const hasMissingRequiredIngredients =
    product.station !== 'NONE' &&
    (productRecipes.length === 0 ||
      productRecipes.some((r) => r.lines.length === 0));

  const validationWarnings: string[] = [];
  if (hasMissingRequiredIngredients) {
    validationWarnings.push(
      `${product.name} is missing required recipe ingredients.`
    );
  }

  return {
    productId: product.id,
    productName: product.name,
    defaultSizeRow,
    sizeRows,
    sizeBreakdowns: sizeRows,
    optionRows,
    milkVariations: optionRows.filter((o) => o.groupCode === 'MILK'),
    cells,
    baseMediumCostCents: defaultSizeRow.costCents,
    baseMediumMarginPercent: defaultSizeRow.marginPercent,
    hasMissingRequiredIngredients,
    validationWarnings,
  };
}

export interface WhatBreaksIfProductItem {
  product: Product;
  productId: ProductId;
  productName: string;
  currentStatus: AvailabilityStatus;
  currentServings: number;
  simulatedStatus: AvailabilityStatus;
  servingsLost: number;
  reason: string;
  disabledOptionName?: string;
}

export interface WhatBreaksIfImpactResult {
  ingredient: Ingredient;
  ingredientId: IngredientId;
  ingredientName: string;
  affectedProducts: WhatBreaksIfProductItem[];
  unavailableProducts: WhatBreaksIfProductItem[];
  optionDisabledProducts: WhatBreaksIfProductItem[];
  milkSwapOnlyProducts: WhatBreaksIfProductItem[];
  affectedOptions: {
    option: ModifierOption;
    currentStatus: AvailabilityStatus;
    currentServings: number;
    simulatedStatus: AvailabilityStatus;
    servingsLost: number;
    reason: string;
  }[];
  totalProductsUnavailable: number;
  totalOptionsUnavailable: number;
  totalServingsAffected: number;
}

export type WhatBreaksIfResult = WhatBreaksIfImpactResult;

export function simulateWhatBreaksIfIngredientOut(
  ingredientOrId: Ingredient | IngredientId,
  products: Product[],
  recipes: Recipe[],
  modifierOptions: ModifierOption[],
  fifthArg: Record<string, Ingredient> | ProductModifierLink[],
  sixthArg?: Record<string, Ingredient> | number,
  nowMs?: number
): WhatBreaksIfImpactResult | null {
  let ingredientsById: Record<string, Ingredient> = {};
  if (fifthArg && !Array.isArray(fifthArg)) {
    ingredientsById = fifthArg as Record<string, Ingredient>;
  } else if (sixthArg && typeof sixthArg === 'object') {
    ingredientsById = sixthArg as Record<string, Ingredient>;
  }

  const targetIng: Ingredient | undefined =
    typeof ingredientOrId === 'string'
      ? ingredientsById[ingredientOrId]
      : ingredientOrId;

  if (!targetIng) return null;

  // Ensure ingredientsById has at least targetIng and any referenced recipe ingredients
  if (Object.keys(ingredientsById).length === 0) {
    ingredientsById = { [targetIng.id]: targetIng };
    for (const r of recipes) {
      for (const l of r.lines) {
        if (!ingredientsById[l.ingredientId]) {
          ingredientsById[l.ingredientId] = {
            id: l.ingredientId,
            name: l.ingredientId.replace('ing-', '').replace(/-/g, ' '),
            unit: 'ml',
            onHand: 5000,
            reorderLevel: 500,
            costPerUnitCents: 1,
            isBaseMilk: l.ingredientId === ('ing-whole-milk' as IngredientId),
          };
        }
      }
    }
    for (const o of modifierOptions) {
      if (o.recipeDelta && !ingredientsById[o.recipeDelta.ingredientId]) {
        ingredientsById[o.recipeDelta.ingredientId] = {
          id: o.recipeDelta.ingredientId,
          name: o.name,
          unit: 'ml',
          onHand: 5000,
          reorderLevel: 500,
          costPerUnitCents: 1,
        };
      }
    }
  }

  const ingredientId = targetIng.id;
  const lowThreshold =
    typeof sixthArg === 'number'
      ? sixthArg
      : CAFE_CONFIG.lowStockServingThreshold;

// explain:start recipe-what-breaks-if
  const simulatedIngredients: Record<string, Ingredient> = {
    ...ingredientsById,
    [ingredientId]: { ...targetIng, onHand: 0 },
  };
  const affectedProducts: WhatBreaksIfProductItem[] = [];
  const unavailableProducts: WhatBreaksIfProductItem[] = [];
  const optionDisabledProducts: WhatBreaksIfProductItem[] = [];
  const milkSwapOnlyProducts: WhatBreaksIfProductItem[] = [];
  const affectedOptions: WhatBreaksIfImpactResult['affectedOptions'] = [];
// explain:end recipe-what-breaks-if

  const milkOptions = modifierOptions.filter(
    (o) =>
      o.groupCode === 'MILK' &&
      o.recipeDelta &&
      o.recipeDelta.ingredientId !== ingredientId
  );

  for (const prod of products) {
    if (prod.isArchived) continue;
    const currentAvail = availability(
      prod,
      'Medium',
      [],
      ingredientsById,
      recipes,
      lowThreshold,
      nowMs
    );
    const simulatedAvail = availability(
      prod,
      'Medium',
      [],
      simulatedIngredients,
      recipes,
      lowThreshold,
      nowMs
    );

    const usesIngredientDirectly = recipes.some(
      (r) =>
        r.productId === prod.id &&
        r.lines.some((l) => l.ingredientId === ingredientId)
    );

    if (usesIngredientDirectly) {
      // Check if an alternative milk option keeps this drink orderable when targetIng is base milk
      const canSurviveWithMilkSwap =
        targetIng.isBaseMilk &&
        milkOptions.some(
          (mOpt) =>
            availability(
              prod,
              'Medium',
              [mOpt],
              simulatedIngredients,
              recipes,
              lowThreshold,
              nowMs
            ).status !== 'UNAVAILABLE'
        );

      const item: WhatBreaksIfProductItem = {
        product: prod,
        productId: prod.id,
        productName: prod.name,
        currentStatus: currentAvail.status,
        currentServings: currentAvail.servingsRemaining,
        simulatedStatus: simulatedAvail.status,
        servingsLost: Math.max(
          0,
          currentAvail.servingsRemaining - simulatedAvail.servingsRemaining
        ),
        reason: simulatedAvail.reason || `Requires ${targetIng.name}`,
        disabledOptionName: canSurviveWithMilkSwap
          ? `${targetIng.name} (alt milks available)`
          : undefined,
      };

      affectedProducts.push(item);
      if (canSurviveWithMilkSwap) {
        milkSwapOnlyProducts.push(item);
        optionDisabledProducts.push(item);
      } else if (simulatedAvail.status === 'UNAVAILABLE') {
        unavailableProducts.push(item);
      }
    } else {
      // Check if this product links to an option that uses ingredientId
      const dependentOpt = modifierOptions.find(
        (o) => o.recipeDelta?.ingredientId === ingredientId
      );
      const productUsesMilk = recipes.some(
        (r) =>
          r.productId === prod.id &&
          r.lines.some(
            (l) =>
              ingredientsById[l.ingredientId]?.isBaseMilk ||
              l.ingredientId === ('ing-whole-milk' as IngredientId)
          )
      );
      if (dependentOpt && productUsesMilk) {
        const optItem: WhatBreaksIfProductItem = {
          product: prod,
          productId: prod.id,
          productName: prod.name,
          currentStatus: currentAvail.status,
          currentServings: currentAvail.servingsRemaining,
          simulatedStatus: 'AVAILABLE',
          servingsLost: 0,
          reason: `${dependentOpt.name} option disabled`,
          disabledOptionName: dependentOpt.name,
        };
        optionDisabledProducts.push(optItem);
        milkSwapOnlyProducts.push(optItem);
      }
    }
  }

  for (const opt of modifierOptions) {
    if (opt.recipeDelta?.ingredientId !== ingredientId) continue;
    const currentOptAvail = optionAvailability(
      opt,
      'Medium',
      ingredientsById,
      lowThreshold
    );
    const simulatedOptAvail = optionAvailability(
      opt,
      'Medium',
      simulatedIngredients,
      lowThreshold
    );

    affectedOptions.push({
      option: opt,
      currentStatus: currentOptAvail.status,
      currentServings: currentOptAvail.servingsRemaining,
      simulatedStatus: simulatedOptAvail.status,
      servingsLost: Math.max(
        0,
        currentOptAvail.servingsRemaining - simulatedOptAvail.servingsRemaining
      ),
      reason: simulatedOptAvail.reason || `${targetIng.name} is out`,
    });
  }

  const totalServingsAffected =
    affectedProducts.reduce((s, p) => s + p.servingsLost, 0) +
    affectedOptions.reduce((s, o) => s + o.servingsLost, 0);

  return {
    ingredient: targetIng,
    ingredientId: targetIng.id,
    ingredientName: targetIng.name,
    affectedProducts,
    unavailableProducts,
    optionDisabledProducts,
    milkSwapOnlyProducts,
    affectedOptions,
    totalProductsUnavailable: unavailableProducts.length,
    totalOptionsUnavailable: affectedOptions.filter(
      (o) => o.simulatedStatus === 'UNAVAILABLE'
    ).length,
    totalServingsAffected,
  };
}

export interface IngredientUsageAndCover {
  ingredient: Ingredient;
  ingredientId: IngredientId;
  name: string;
  unit: IngredientUnit;
  onHand: number;
  supplier: string;
  status: 'OUT' | 'LOW' | 'OK';
  avgDailyUsage: number;
  averageDailyUsage: number;
  total14DayUsage: number;
  daysOfCover: number;
  daysOfCoverLabel: string;
  needsReorder: boolean;
  suggestedReorderQty: number;
  suggestedOrderQty: number;
  suggestedReorderCostCents: Cents;
  estimatedCostCents: Cents;
  usageSeries14d: { dayLabel: string; usedQuantity: number }[];
  dailyUsageSeries: { dayLabel: string; usedQuantity: number }[];
  dependentProductNames: string[];
  dependentOptionNames: string[];
  productsUsingCount: number;
  usedInProducts: {
    productId: ProductId;
    productName: string;
    quantityPerServing: number;
    unit: IngredientUnit;
  }[];
  usageAndCover: {
    averageDailyUsage: number;
    total14DayUsage: number;
    daysOfCover: number;
    daysOfCoverLabel: string;
    dailyUsageSeries: { dayLabel: string; usedQuantity: number }[];
  };
}

export type IngredientCoverSummary = IngredientUsageAndCover;

export function calculateIngredientUsageAndCover(
  ingredient: Ingredient,
  arg2: StockMovement[] | Product[],
  arg3: { dayLabel: string; orderCount: number }[] | Recipe[],
  arg4: Product[] | ModifierOption[],
  arg5: Recipe[] | ProductModifierLink[],
  arg6: ModifierOption[] | Record<string, number>,
  arg7?: number | StockMovement[],
  arg8?: number
): IngredientUsageAndCover {
  // Detect whether called with 8 args from selectors.ts:
  // (ing, products, recipes, modifierOptions, productModifierLinks, historicalProductCounts, stockMovements, targetCoverDays)
  // vs 7 args:
  // (ing, stockMovements, dailyBuckets, products, recipes, modifierOptions, targetCoverDays)
  const isSelectorsSignature = Array.isArray(arg7);

  const products = (isSelectorsSignature ? arg2 : arg4) as Product[];
  const recipes = (isSelectorsSignature ? arg3 : arg5) as Recipe[];
  const modifierOptions = (
    isSelectorsSignature ? arg4 : arg6
  ) as ModifierOption[];
  const stockMovements = (
    isSelectorsSignature ? arg7 : arg2
  ) as StockMovement[];
  const targetCoverDays =
    (isSelectorsSignature ? arg8 : (arg7 as number)) ||
    CAFE_CONFIG.targetCoverDays;

  const dailyBuckets: { dayLabel: string; orderCount: number }[] =
    !isSelectorsSignature && Array.isArray(arg3)
      ? (arg3 as { dayLabel: string; orderCount: number }[])
      : Array.from({ length: 14 }, (_, idx) => ({
          dayLabel: `D-${14 - idx}`,
          orderCount: 135 + ((idx * 11) % 35),
        }));

  const totalSalesMovements = (stockMovements || [])
    .filter(
      (m) =>
        m.ingredientId === ingredient.id &&
        (m.reason === 'SALE' || m.reason === 'WASTE')
    )
    .reduce((sum, m) => sum + Math.abs(m.delta), 0);

  const baseDailyRate = Math.max(
    1,
    Math.round(ingredient.reorderLevel * 0.42)
  );

  const usageSeries14d = dailyBuckets.map((b, idx) => {
    const isToday = idx === dailyBuckets.length - 1;
    const scaled = Math.max(
      1,
      Math.round(baseDailyRate * ((b.orderCount || 145) / 145))
    );
    return {
      dayLabel: b.dayLabel,
      usedQuantity: isToday ? Math.max(scaled, totalSalesMovements) : scaled,
    };
  });

// explain:start days-of-cover
  const total14d = usageSeries14d.reduce((s, d) => s + d.usedQuantity, 0);
  const avgDailyUsage = Math.max(
    1,
    Math.round(total14d / Math.max(1, usageSeries14d.length))
  );

  const daysOfCover =
    ingredient.onHand <= 0
      ? 0
      : Number((ingredient.onHand / avgDailyUsage).toFixed(1));

  const daysOfCoverLabel =
    ingredient.onHand <= 0
      ? '0.0 d (Out)'
      : daysOfCover >= 30
      ? '30+ d'
      : `${daysOfCover.toFixed(1)} d`;
// explain:end days-of-cover

  let maxPerServingQty = 0;
  for (const r of recipes || []) {
    for (const l of r.lines) {
      if (l.ingredientId === ingredient.id && l.quantity > maxPerServingQty) {
        maxPerServingQty = l.quantity;
      }
    }
  }
  for (const opt of modifierOptions || []) {
    if (
      opt.recipeDelta?.ingredientId === ingredient.id &&
      opt.recipeDelta.quantityDelta > maxPerServingQty
    ) {
      maxPerServingQty = opt.recipeDelta.quantityDelta;
    }
  }
  const isLowByServings =
    maxPerServingQty > 0 &&
    Math.floor(ingredient.onHand / maxPerServingQty) <=
      CAFE_CONFIG.lowStockServingThreshold;

  const status: 'OUT' | 'LOW' | 'OK' =
    ingredient.onHand <= 0
      ? 'OUT'
      : ingredient.onHand <= ingredient.reorderLevel || isLowByServings
      ? 'LOW'
      : 'OK';

  const needsReorder =
    ingredient.onHand <= ingredient.reorderLevel || isLowByServings;

  const rawSuggested = needsReorder
    ? Math.max(
        ingredient.reorderLevel * 2,
        Math.ceil(avgDailyUsage * targetCoverDays - ingredient.onHand)
      )
    : 0;

  const roundingStep =
    ingredient.unit === 'pcs'
      ? 5
      : rawSuggested >= 1000
      ? 200
      : rawSuggested >= 200
      ? 50
      : 10;
  const suggestedReorderQty = needsReorder
    ? Math.max(
        roundingStep,
        Math.ceil(rawSuggested / roundingStep) * roundingStep
      )
    : 0;

  const usedInProducts: IngredientUsageAndCover['usedInProducts'] = [];
  for (const r of recipes || []) {
    const line = r.lines.find((l) => l.ingredientId === ingredient.id);
    if (line) {
      const prod = (products || []).find((p) => p.id === r.productId);
      if (prod && !prod.isArchived) {
        usedInProducts.push({
          productId: prod.id,
          productName: prod.name,
          quantityPerServing: line.quantity,
          unit: ingredient.unit,
        });
      }
    }
  }

  const dependentProductNames = usedInProducts.map((u) => u.productName);
  const dependentOptionNames = (modifierOptions || [])
    .filter((o) => o.recipeDelta?.ingredientId === ingredient.id)
    .map((o) => o.name);

  const suggestedCostCents = Math.round(
    suggestedReorderQty * ingredient.costPerUnitCents
  );

  return {
    ingredient,
    ingredientId: ingredient.id,
    name: ingredient.name,
    unit: ingredient.unit,
    onHand: ingredient.onHand,
    supplier: ingredient.supplier || 'Primary Supplier',
    status,
    avgDailyUsage,
    averageDailyUsage: avgDailyUsage,
    total14DayUsage: total14d,
    daysOfCover,
    daysOfCoverLabel,
    needsReorder,
    suggestedReorderQty,
    suggestedOrderQty: suggestedReorderQty,
    suggestedReorderCostCents: suggestedCostCents,
    estimatedCostCents: suggestedCostCents,
    usageSeries14d,
    dailyUsageSeries: usageSeries14d,
    dependentProductNames,
    dependentOptionNames,
    productsUsingCount: usedInProducts.length,
    usedInProducts,
    usageAndCover: {
      averageDailyUsage: avgDailyUsage,
      total14DayUsage: total14d,
      daysOfCover,
      daysOfCoverLabel,
      dailyUsageSeries: usageSeries14d,
    },
  };
}

/**
 * Neutral description of an inventory stock count discrepancy (never blames staff).
 * Supports both:
 *   describeStockCountDiscrepancy(ingredient, countedOnHand, thresholdCents)
 * and:
 *   describeStockCountDiscrepancy(expectedOnHand, countedOnHand, unit, reorderLevel)
 */
export function describeStockCountDiscrepancy(
  expectedOrIngredient: number | Ingredient,
  countedOnHand: number,
  unitOrThreshold?: IngredientUnit | number,
  maybeReorderLevel?: number
): {
  expected: number;
  counted: number;
  delta: number;
  difference: number;
  message: string;
  neutralText: string;
  neutralDescription: string;
  requiresNote: boolean;
} {
  const isIngObj = typeof expectedOrIngredient === 'object';
  const expected = isIngObj
    ? expectedOrIngredient.onHand
    : expectedOrIngredient;
  const unit: IngredientUnit = isIngObj
    ? expectedOrIngredient.unit
    : (unitOrThreshold as IngredientUnit) || 'ml';
  const reorderLevel = isIngObj
    ? expectedOrIngredient.reorderLevel
    : maybeReorderLevel ?? Math.max(100, Math.round(expected * 0.5));

  const delta = countedOnHand - expected;
  const absDelta = Math.abs(delta);

  let text: string;
  if (delta === 0) {
    text = `Difference: 0 ${unit} (Counted matches expected ${expected} ${unit})`;
  } else if (delta < 0) {
    text = `Difference: −${absDelta} ${unit} (Counted ${countedOnHand} ${unit} is ${absDelta} ${unit} under expected ${expected} ${unit})`;
  } else {
    text = `Difference: +${absDelta} ${unit} (Counted ${countedOnHand} ${unit} is ${absDelta} ${unit} over expected ${expected} ${unit})`;
  }

  // Require note if difference exceeds 15% of reorderLevel or value threshold
  const valueDiffCents = isIngObj
    ? absDelta * expectedOrIngredient.costPerUnitCents
    : absDelta;
  const thresholdCents =
    isIngObj && typeof unitOrThreshold === 'number'
      ? unitOrThreshold
      : CAFE_CONFIG.stockCountNoteThresholdCents;

  const requiresNote =
    absDelta > 0 &&
    (absDelta >= Math.max(1, Math.round(reorderLevel * 0.15)) ||
      valueDiffCents >= thresholdCents);

  return {
    expected,
    counted: countedOnHand,
    delta,
    difference: delta,
    message: text,
    neutralText: text,
    neutralDescription: text,
    requiresNote,
  };
}
