import { CAFE_CONFIG } from '../domain/config';
import {
  asId,
  AvailabilityResult,
  DrinkSizeName,
  Ingredient,
  IngredientId,
  ModifierOption,
  ModifierOptionId,
  Order,
  Product,
  Recipe,
  RecipeLine,
  StockMovement,
  StockMovementId,
} from '../domain/types';

/**
 * Engine 2: Inventory Depletion & Auto-Availability Engine.
 * - Computes exact ingredient requirements for any product + size + modifier options.
 * - Evaluates whether a product or individual modifier option is AVAILABLE, LOW (<= 5 servings),
 *   or UNAVAILABLE with the limiting ingredient named ("Oat milk is out").
 * - Idempotently depletes ingredients for an order through StockMovement rows.
 */

const SIZE_SCALE_FACTOR: Record<DrinkSizeName, number> = {
  Small: 0.8,
  Medium: 1.0,
  Large: 1.25,
  Standard: 1.0,
};

/**
 * Resolves the combined ingredient requirements for 1 unit of a product
 * given the chosen size and modifier options.
 */
export function resolveUnitRecipeRequirements(
  product: Product,
  size: DrinkSizeName,
  selectedOptions: ModifierOption[],
  recipes: Recipe[],
  ingredientsById: Record<string, Ingredient>
): RecipeLine[] {
  const exactRecipe =
    recipes.find((r) => r.productId === product.id && r.size === size) ||
    recipes.find((r) => r.productId === product.id && r.size === 'Medium') ||
    recipes.find((r) => r.productId === product.id && r.size === 'Standard') ||
    recipes.find((r) => r.productId === product.id);

  const scale =
    exactRecipe && exactRecipe.size !== size
      ? SIZE_SCALE_FACTOR[size] || 1.0
      : 1.0;

  const requirementMap = new Map<IngredientId, number>();

  if (exactRecipe) {
    for (const line of exactRecipe.lines) {
      requirementMap.set(
        line.ingredientId,
        Math.round(line.quantity * scale)
      );
    }
  }

  // Check if any selected option replaces base milk (e.g., Oat Milk, Almond Milk, Skim Milk)
  const milkReplacementOption = selectedOptions.find(
    (opt) => opt.recipeDelta?.replacesBaseMilk
  );

  if (milkReplacementOption && milkReplacementOption.recipeDelta) {
    // Find base milk quantity in the recipe
    let baseMilkQuantity = 0;
    for (const [ingId, qty] of Array.from(requirementMap.entries())) {
      const ing = ingredientsById[ingId];
      if (ing?.isBaseMilk) {
        baseMilkQuantity += qty;
        requirementMap.delete(ingId);
      }
    }
    const replacementQty =
      baseMilkQuantity > 0
        ? baseMilkQuantity
        : Math.round(
            milkReplacementOption.recipeDelta.quantityDelta *
              (SIZE_SCALE_FACTOR[size] || 1.0)
          );
    const targetIngId = milkReplacementOption.recipeDelta.ingredientId;
    requirementMap.set(
      targetIngId,
      (requirementMap.get(targetIngId) || 0) + replacementQty
    );
  }

  // Apply non-replacement modifier option deltas (extra shot, syrups, etc.)
  for (const opt of selectedOptions) {
    if (!opt.recipeDelta || opt.recipeDelta.replacesBaseMilk) continue;
    const { ingredientId, quantityDelta, scaleWithSize } = opt.recipeDelta;
    const delta = scaleWithSize
      ? Math.round(quantityDelta * (SIZE_SCALE_FACTOR[size] || 1.0))
      : quantityDelta;
    const nextQty = (requirementMap.get(ingredientId) || 0) + delta;
    if (nextQty > 0) {
      requirementMap.set(ingredientId, nextQty);
    } else {
      requirementMap.delete(ingredientId);
    }
  }

  return Array.from(requirementMap.entries()).map(
    ([ingredientId, quantity]) => ({
      ingredientId,
      quantity,
    })
  );
}

/**
 * Computes availability for a product with given size and selected options.
 * Returns AVAILABLE, LOW (can make <= 5 servings), or UNAVAILABLE with the limiting ingredient named.
 */
export function availability(
  product: Product,
  size: DrinkSizeName,
  selectedOptions: ModifierOption[],
  ingredientsById: Record<string, Ingredient>,
  recipes: Recipe[],
  lowThreshold: number = CAFE_CONFIG.lowStockServingThreshold,
  nowMs?: number
): AvailabilityResult {
  if (!product.isActive) {
    return {
      status: 'UNAVAILABLE',
      servingsRemaining: 0,
      reason: 'Paused by manager',
    };
  }

  if (
    product.pausedReason &&
    (!product.pausedUntil || nowMs === undefined || nowMs < product.pausedUntil)
  ) {
    const cleanReason = product.pausedReason.trim();
    const formatted =
      cleanReason.toLowerCase().startsWith('paused')
        ? cleanReason
        : `Paused (${cleanReason.toLowerCase()})`;
    return {
      status: 'PAUSED',
      servingsRemaining: 0,
      isPaused: true,
      pauseReason: cleanReason,
      pausedUntil: product.pausedUntil,
      reason: formatted,
    };
  }

  for (const opt of selectedOptions) {
    if (opt.isPausedByManager) {
      return {
        status: 'UNAVAILABLE',
        servingsRemaining: 0,
        reason: `${opt.name} is paused`,
      };
    }
  }

  const reqs = resolveUnitRecipeRequirements(
    product,
    size,
    selectedOptions,
    recipes,
    ingredientsById
  );

  if (reqs.length === 0) {
    return {
      status: 'AVAILABLE',
      servingsRemaining: 99,
    };
  }

// explain:start inventory-depletion-and-availability
  let minServings = Infinity;
  let limitingIngredient: Ingredient | undefined;

  for (const req of reqs) {
    if (req.quantity <= 0) continue;
    const ing = ingredientsById[req.ingredientId];
    const onHand = ing ? Math.max(0, ing.onHand) : 0;
    const possibleServings = Math.floor(onHand / req.quantity);
    if (possibleServings < minServings) {
      minServings = possibleServings;
      limitingIngredient = ing;
    }
  }
  if (minServings <= 0) {
    const ingName = limitingIngredient?.name || 'Required ingredient';
    return { status: 'UNAVAILABLE', servingsRemaining: 0, limitingIngredientId: limitingIngredient?.id, limitingIngredientName: ingName, reason: `${ingName} is out` };
  }
// explain:end inventory-depletion-and-availability

  if (minServings <= lowThreshold) {
    const ingName = limitingIngredient?.name || 'Stock';
    return {
      status: 'LOW',
      servingsRemaining: minServings,
      limitingIngredientId: limitingIngredient?.id,
      limitingIngredientName: ingName,
      reason: `${minServings} left (${ingName} low)`,
    };
  }

  return {
    status: 'AVAILABLE',
    servingsRemaining: minServings,
    limitingIngredientId: limitingIngredient?.id,
    limitingIngredientName: limitingIngredient?.name,
  };
}

/**
 * Evaluates independent availability of a single ModifierOption (e.g., Oat milk vs Almond milk).
 */
export function optionAvailability(
  option: ModifierOption,
  size: DrinkSizeName,
  ingredientsById: Record<string, Ingredient>,
  lowThreshold: number = CAFE_CONFIG.lowStockServingThreshold
): AvailabilityResult {
  if (option.isPausedByManager) {
    return {
      status: 'UNAVAILABLE',
      servingsRemaining: 0,
      reason: `${option.name} is paused`,
    };
  }

  if (!option.recipeDelta) {
    return {
      status: 'AVAILABLE',
      servingsRemaining: 99,
    };
  }

  const ing = ingredientsById[option.recipeDelta.ingredientId];
  if (!ing) {
    return {
      status: 'AVAILABLE',
      servingsRemaining: 99,
    };
  }

  const scale = option.recipeDelta.scaleWithSize
    ? SIZE_SCALE_FACTOR[size] || 1.0
    : 1.0;
  const requiredQty = Math.max(
    1,
    Math.round(option.recipeDelta.quantityDelta * scale)
  );
  const servingsRemaining = Math.floor(Math.max(0, ing.onHand) / requiredQty);

  if (servingsRemaining <= 0) {
    return {
      status: 'UNAVAILABLE',
      servingsRemaining: 0,
      limitingIngredientId: ing.id,
      limitingIngredientName: ing.name,
      reason: `${ing.name} is out`,
    };
  }

  if (servingsRemaining <= lowThreshold) {
    return {
      status: 'LOW',
      servingsRemaining,
      limitingIngredientId: ing.id,
      limitingIngredientName: ing.name,
      reason: `${servingsRemaining} left (${ing.name} low)`,
    };
  }

  return {
    status: 'AVAILABLE',
    servingsRemaining,
    limitingIngredientId: ing.id,
    limitingIngredientName: ing.name,
  };
}

export interface DepletionResult {
  updatedIngredients: Record<string, Ingredient>;
  newMovements: StockMovement[];
  newlyLowIngredients: Ingredient[];
  newlyOutIngredients: Ingredient[];
  wasAlreadyDepleted: boolean;
}

/**
 * Depletes stock for an order idempotently per (orderId, lineId).
 * If a line was already depleted in `existingMovements`, it is never deducted twice.
 */
export function deplete(
  order: Order,
  productsById: Record<string, Product>,
  optionsById: Record<ModifierOptionId, ModifierOption>,
  recipes: Recipe[],
  ingredientsById: Record<string, Ingredient>,
  existingMovements: StockMovement[],
  nowMs: number
): DepletionResult {
  const alreadyDepletedLineIds = new Set(
    existingMovements
      .filter((m) => m.orderId === order.id && m.reason === 'SALE' && m.lineId)
      .map((m) => m.lineId!)
  );

  const hasOrderLevelDepletion =
    existingMovements.some(
      (m) => m.orderId === order.id && m.reason === 'SALE' && !m.lineId
    );

  const linesToDeplete = order.lines.filter(
    (l) =>
      l.status !== 'REMOVED' &&
      !alreadyDepletedLineIds.has(l.id) &&
      !hasOrderLevelDepletion
  );

  if (linesToDeplete.length === 0) {
    return {
      updatedIngredients: ingredientsById,
      newMovements: [],
      newlyLowIngredients: [],
      newlyOutIngredients: [],
      wasAlreadyDepleted: true,
    };
  }

  const updatedIngredients: Record<string, Ingredient> = {};
  for (const [k, v] of Object.entries(ingredientsById)) {
    updatedIngredients[k] = { ...v };
  }

  const newMovements: StockMovement[] = [];
  const touchedIngredientIds = new Set<string>();

  let movementCounter = existingMovements.length + 1;

  for (const line of linesToDeplete) {
    const product = productsById[line.productId];
    if (!product) continue;

    const sizeOption = line.selectedOptions.find(
      (o) => o.groupCode === 'SIZE'
    );
    const sizeName: DrinkSizeName =
      sizeOption?.name === 'Small' ||
      sizeOption?.name === 'Medium' ||
      sizeOption?.name === 'Large'
        ? sizeOption.name
        : 'Medium';

    const resolvedModifierOptions = line.selectedOptions
      .map((o) => optionsById[o.optionId])
      .filter((o): o is ModifierOption => Boolean(o));

    const unitReqs = resolveUnitRecipeRequirements(
      product,
      sizeName,
      resolvedModifierOptions,
      recipes,
      updatedIngredients
    );

    for (const req of unitReqs) {
      const totalDelta = -(req.quantity * line.qty);
      if (totalDelta === 0) continue;

      const currentIng = updatedIngredients[req.ingredientId];
      if (!currentIng) continue;

      const nextOnHand = Math.max(0, currentIng.onHand + totalDelta);
      updatedIngredients[req.ingredientId] = {
        ...currentIng,
        onHand: nextOnHand,
      };
      touchedIngredientIds.add(req.ingredientId);

      newMovements.push({
        id: asId<StockMovementId>(`mov-${order.id}-${line.id}-${movementCounter++}`),
        ingredientId: req.ingredientId,
        delta: totalDelta,
        reason: 'SALE',
        orderId: order.id,
        lineId: line.id,
        createdAt: nowMs,
        note: `Order #${order.orderNumber} · ${line.qty}x ${line.snapshotName}`,
      });
    }
  }

  const newlyLowIngredients: Ingredient[] = [];
  const newlyOutIngredients: Ingredient[] = [];

  for (const ingId of Array.from(touchedIngredientIds)) {
    const before = ingredientsById[ingId];
    const after = updatedIngredients[ingId];
    if (!before || !after) continue;

    if (before.onHand > 0 && after.onHand === 0) {
      newlyOutIngredients.push(after);
    } else if (
      before.onHand > before.reorderLevel &&
      after.onHand <= after.reorderLevel &&
      after.onHand > 0
    ) {
      newlyLowIngredients.push(after);
    } else if (after.onHand <= after.reorderLevel && after.onHand > 0) {
      newlyLowIngredients.push(after);
    }
  }

  return {
    updatedIngredients,
    newMovements,
    newlyLowIngredients,
    newlyOutIngredients,
    wasAlreadyDepleted: false,
  };
}
