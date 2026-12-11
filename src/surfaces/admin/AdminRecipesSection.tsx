import React, { useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { DrinkArt } from '../../components/DrinkArt';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { api, selectors, useAlbaState } from '../../data/api';
import { IngredientId, ProductId, RecipeLine } from '../../domain/types';
import { formatCents } from '../../logic/pricing';
import {
  clearFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '../../utils/preferences';

export const AdminRecipesSection: React.FC = () => {
  const state = useAlbaState();

  const activeProducts = useMemo(
    () =>
      state.products
        .filter((p) => !p.isArchived)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [state.products]
  );

  const getBaseLinesForProduct = (pid: ProductId): RecipeLine[] => {
    const rec =
      state.recipes.find(
        (r) =>
          r.productId === pid &&
          (r.size === 'Medium' || r.size === 'Standard')
      ) || state.recipes.find((r) => r.productId === pid);
    return rec ? rec.lines.map((l) => ({ ...l })) : [];
  };

  const initialProductId =
    activeProducts.find((p) => p.slug === 'latte' || p.slug === 'flat-white')
      ?.id ||
    activeProducts[0]?.id ||
    ('prod-latte' as ProductId);

  const [selectedProductId, setSelectedProductId] =
    useState<ProductId>(initialProductId);

  const selectedProduct =
    activeProducts.find((p) => p.id === selectedProductId) || activeProducts[0];

  const [draftLines, setDraftLines] = useState<RecipeLine[]>(() => {
    const saved = loadFormDraft<RecipeLine[]>(`recipe_${initialProductId}`);
    if (saved) return saved;
    return selectedProduct ? getBaseLinesForProduct(selectedProduct.id) : [];
  });
  const [restoredDraft, setRestoredDraft] = useState<boolean>(() =>
    Boolean(loadFormDraft<RecipeLine[]>(`recipe_${initialProductId}`))
  );
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSelectProduct = (pid: ProductId) => {
    setSelectedProductId(pid);
    const saved = loadFormDraft<RecipeLine[]>(`recipe_${pid}`);
    if (saved) {
      setDraftLines(saved);
      setRestoredDraft(true);
    } else {
      setDraftLines(getBaseLinesForProduct(pid));
      setRestoredDraft(false);
    }
    setFeedbackMsg(null);
    setErrorMsg(null);
  };

  // Live preview of cost, gross margin, and servings possible with draft recipe lines
  const draftPreview = useMemo(() => {
    if (!selectedProduct) return null;
    const simulatedState = {
      ...state,
      recipes: state.recipes.map((r) =>
        r.productId === selectedProduct.id ? { ...r, lines: draftLines } : r
      ),
    };
    return selectors.selectProductRecipeCostTable(
      simulatedState,
      selectedProduct.id
    );
  }, [state, selectedProduct, draftLines]);

  const updateDraftLines = (next: RecipeLine[]) => {
    setDraftLines(next);
    if (selectedProduct) {
      saveFormDraft(`recipe_${selectedProduct.id}`, next);
    }
  };

  const handleLineQuantityChange = (idx: number, nextQtyStr: string) => {
    const val = Math.max(0, Number(nextQtyStr) || 0);
    updateDraftLines(
      draftLines.map((line, i) => (i === idx ? { ...line, quantity: val } : line))
    );
  };

  const handleLineIngredientChange = (
    idx: number,
    nextIngId: IngredientId
  ) => {
    updateDraftLines(
      draftLines.map((line, i) =>
        i === idx ? { ...line, ingredientId: nextIngId } : line
      )
    );
  };

  const handleAddRecipeLine = () => {
    const allIngs = Object.values(state.ingredients);
    const used = new Set(draftLines.map((l) => l.ingredientId));
    const candidate = allIngs.find((i) => !used.has(i.id)) || allIngs[0];
    if (!candidate) return;
    updateDraftLines([
      ...draftLines,
      {
        ingredientId: candidate.id,
        quantity: candidate.unit === 'pcs' ? 1 : 30,
      },
    ]);
  };

  const handleRemoveRecipeLine = (idx: number) => {
    updateDraftLines(draftLines.filter((_, i) => i !== idx));
  };

  const handleSaveRecipe = async () => {
    if (!selectedProduct) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await api.upsertRecipe({
      productId: selectedProduct.id,
      lines: draftLines,
    });
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not update recipe.');
      return;
    }
    clearFormDraft(`recipe_${selectedProduct.id}`);
    setRestoredDraft(false);
    setFeedbackMsg(
      `Saved recipe for ${selectedProduct.name}. Cost, margin, and servings left updated across the café.`
    );
  };

  const handleResetDraft = () => {
    if (!selectedProduct) return;
    clearFormDraft(`recipe_${selectedProduct.id}`);
    setDraftLines(getBaseLinesForProduct(selectedProduct.id));
    setRestoredDraft(false);
    setFeedbackMsg(null);
    setErrorMsg(null);
  };

  if (!selectedProduct || !draftPreview) {
    return null;
  }

  const mediumRow =
    draftPreview.sizeBreakdowns.find((s) => s.size === 'Medium') ||
    draftPreview.sizeBreakdowns[0];

  const ingredientsList = Object.values(state.ingredients).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  return (
    <div className="space-y-6" data-explain="recipe-cost-and-margin">
      {errorMsg && (
        <div className="p-4 rounded-[18px] bg-[var(--danger)]/12 text-[14px] text-[var(--danger)] font-medium">
          {errorMsg}
        </div>
      )}
      {feedbackMsg && (
        <div className="p-4 rounded-[18px] bg-[var(--brand-soft)] text-[14px] text-[var(--brand)] font-medium">
          {feedbackMsg}
        </div>
      )}
      {restoredDraft && (
        <div className="p-4 rounded-[18px] bg-[var(--surface-2)] text-[14px] text-[var(--ink)] flex flex-wrap items-center justify-between gap-3">
          <span>Restored draft recipe edits for {selectedProduct.name}.</span>
          <Button variant="secondary" size="sm" onClick={handleResetDraft}>
            Discard draft
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Product Selector List (no thumbnail clutter) */}
        <div className="lg:col-span-4 rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between">
            <h2 className="font-display font-semibold text-[16px] text-[var(--ink)]">
              Menu recipes ({activeProducts.length})
            </h2>
            <span className="text-[13px] text-[var(--muted)]">Margin</span>
          </div>

          <div className="divide-y divide-[var(--line)] max-h-[640px] overflow-y-auto">
            {activeProducts.map((prod) => {
              const info = selectors.selectProductRecipeCostTable(
                state,
                prod.id
              );
              const med =
                info?.sizeBreakdowns.find((s) => s.size === 'Medium') ||
                info?.sizeBreakdowns[0];
              const isSelected = prod.id === selectedProduct.id;
              return (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => handleSelectProduct(prod.id)}
                  className={`w-full min-h-[60px] px-5 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--brand-soft)]/70'
                      : 'hover:bg-[var(--surface)]'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="font-display font-semibold text-[15px] text-[var(--ink)] block truncate">
                      {prod.name}
                    </span>
                    <span className="text-[13px] text-[var(--muted)]">
                      {med?.servingsPossible ?? 0} servings left
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`font-display font-semibold text-[14px] block ${
                        (med?.marginPercent ?? 0) < 55
                          ? 'text-[var(--warn)]'
                          : 'text-[var(--brand)]'
                      }`}
                    >
                      {med?.marginPercent ?? 0}%
                    </span>
                    <span className="text-[13px] text-[var(--muted)]">
                      Cost {formatCents(med?.costCents ?? 0)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Active Recipe Editor */}
        <div className="lg:col-span-8 space-y-6">
          <div className="p-6 rounded-[28px] bg-[var(--raised)] alba-e1 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--line)] pb-4">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-[18px] bg-[var(--surface-2)] flex items-center justify-center shrink-0">
                  <DrinkArt artKey={selectedProduct.artKey} size={46} />
                </div>
                <div>
                  <span className="text-[13px] text-[var(--muted)]">
                    {selectedProduct.station === 'BAR' ? 'Bar' : 'Kitchen'}{' '}
                    station · {selectedProduct.prepSeconds}s prep
                  </span>
                  <h2 className="font-display font-semibold text-2xl text-[var(--ink)]">
                    {selectedProduct.name}
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleResetDraft}
                >
                  Revert
                </Button>
                <Button variant="primary" size="sm" onClick={handleSaveRecipe}>
                  Save recipe
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-5">
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  Sell price (Medium)
                </span>
                <Numeral
                  value={selectedProduct.basePriceCents}
                  isCents
                  className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)] mt-1 block"
                />
              </div>
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  Ingredient cost
                </span>
                <Numeral
                  value={mediumRow?.costCents ?? 0}
                  isCents
                  className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)] mt-1 block"
                />
              </div>
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  Gross margin
                </span>
                <span
                  className={`font-display font-semibold text-2xl sm:text-3xl mt-1 block ${
                    (mediumRow?.marginPercent ?? 0) < 55
                      ? 'text-[var(--warn)]'
                      : 'text-[var(--brand)]'
                  }`}
                >
                  {mediumRow?.marginPercent ?? 0}%
                </span>
              </div>
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  Servings possible
                </span>
                <div className="flex items-center gap-2 mt-1">
                  <Numeral
                    value={mediumRow?.servingsPossible ?? 0}
                    className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)]"
                  />
                  <Marker
                    kind={
                      (mediumRow?.servingsPossible ?? 0) === 0
                        ? 'unavailable'
                        : (mediumRow?.servingsPossible ?? 0) <= 5
                        ? 'low'
                        : 'available'
                    }
                    label={
                      (mediumRow?.servingsPossible ?? 0) === 0
                        ? 'Out'
                        : (mediumRow?.servingsPossible ?? 0) <= 5
                        ? 'Low'
                        : 'Ready'
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Base Recipe Lines Editor */}
          <div className="p-6 rounded-[28px] bg-[var(--raised)] alba-e1 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
                  Base recipe ingredients (Medium 1.0×)
                </h3>
                <p className="text-[13px] text-[var(--muted)]">
                  Small scales liquid and coffee by 0.8×; Large scales by
                  1.25×.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleAddRecipeLine}
              >
                + Add ingredient
              </Button>
            </div>

            <div className="divide-y divide-[var(--line)]">
              {draftLines.map((line, idx) => {
                const ing = state.ingredients[line.ingredientId];
                const lineCostCents = ing
                  ? Math.round(line.quantity * ing.costPerUnitCents)
                  : 0;
                const lineServings =
                  ing && line.quantity > 0
                    ? Math.floor(ing.onHand / line.quantity)
                    : 0;

                return (
                  <div
                    key={`${line.ingredientId}-${idx}`}
                    className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center text-[14px]"
                  >
                    <div className="sm:col-span-5">
                      <select
                        value={line.ingredientId}
                        onChange={(e) =>
                          handleLineIngredientChange(
                            idx,
                            e.target.value as IngredientId
                          )
                        }
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
                      >
                        {ingredientsList.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} ({item.onHand} {item.unit} on hand)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-3 flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        step={ing?.unit === 'pcs' ? 1 : 5}
                        value={line.quantity}
                        onChange={(e) =>
                          handleLineQuantityChange(idx, e.target.value)
                        }
                        aria-label={`Quantity for ${ing?.name || line.ingredientId}`}
                        className="w-24 min-h-[44px] px-3 py-1.5 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] font-medium tabular-nums"
                      />
                      <span className="text-[13px] text-[var(--muted)]">
                        {ing?.unit}
                      </span>
                    </div>

                    <div className="sm:col-span-3 text-[var(--ink-2)] text-[13px]">
                      Cost:{' '}
                      <strong className="text-[var(--ink)]">
                        {formatCents(lineCostCents)}
                      </strong>{' '}
                      · Cap: <strong>{lineServings}</strong>
                    </div>

                    <div className="sm:col-span-1 text-right">
                      {draftLines.length > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveRecipeLine(idx)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Size Scaling Breakdown Table */}
          <div className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--line)]">
              <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
                Size scaling · Cost & margin
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[14px]">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[13px] font-medium text-[var(--muted)] bg-[var(--surface)]/60">
                    <th className="py-3.5 px-6 font-medium">Size</th>
                    <th className="py-3.5 px-4 text-right font-medium">
                      Sell price
                    </th>
                    <th className="py-3.5 px-4 text-right font-medium">
                      Ingredient cost
                    </th>
                    <th className="py-3.5 px-4 text-right font-medium">
                      Gross profit
                    </th>
                    <th className="py-3.5 px-4 text-right font-medium">
                      Margin
                    </th>
                    <th className="py-3.5 px-6 text-right font-medium">
                      Servings left
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {draftPreview.sizeBreakdowns.map((sz) => (
                    <tr
                      key={sz.size}
                      className="min-h-[60px] hover:bg-[var(--surface)]/60 transition-colors"
                    >
                      <td className="py-3 px-6 font-display font-semibold text-[var(--ink)]">
                        {sz.size}
                      </td>
                      <td className="py-3 px-4 text-right text-[var(--ink)] tabular-nums">
                        {formatCents(sz.sellPriceCents)}
                      </td>
                      <td className="py-3 px-4 text-right text-[var(--ink-2)] tabular-nums">
                        {formatCents(sz.costCents)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-[var(--ink)] tabular-nums">
                        {formatCents(sz.marginCents)}
                      </td>
                      <td className="py-3 px-4 text-right font-display font-semibold">
                        <span
                          className={
                            sz.marginPercent < 55
                              ? 'text-[var(--warn)]'
                              : 'text-[var(--brand)]'
                          }
                        >
                          {sz.marginPercent}%
                        </span>
                      </td>
                      <td className="py-3 px-6 text-right font-semibold text-[var(--ink)] tabular-nums">
                        {sz.servingsPossible}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Milk Variant Impact Table */}
          {draftPreview.milkVariations.length > 0 && (
            <div
              data-explain="recipe-what-breaks-if"
              className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-[var(--line)]">
                <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
                  Milk substitution margin impact (Medium)
                </h3>
                <p className="text-[13px] text-[var(--muted)] mt-0.5">
                  Shows how milk options affect price, cost, and servings left.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[13px] font-medium text-[var(--muted)] bg-[var(--surface)]/60">
                      <th className="py-3.5 px-6 font-medium">Milk option</th>
                      <th className="py-3.5 px-4 text-right font-medium">
                        Sell price
                      </th>
                      <th className="py-3.5 px-4 text-right font-medium">
                        Recipe cost
                      </th>
                      <th className="py-3.5 px-4 text-right font-medium">
                        Margin
                      </th>
                      <th className="py-3.5 px-6 text-right font-medium">
                        Servings left
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {draftPreview.milkVariations.map((sw) => (
                      <tr
                        key={sw.optionId}
                        className="min-h-[60px] hover:bg-[var(--surface)]/60 transition-colors"
                      >
                        <td className="py-3 px-6 font-medium text-[var(--ink)]">
                          {sw.optionName}
                        </td>
                        <td className="py-3 px-4 text-right text-[var(--ink)] tabular-nums">
                          {formatCents(sw.sellPriceCents)}
                        </td>
                        <td className="py-3 px-4 text-right text-[var(--ink-2)] tabular-nums">
                          {formatCents(sw.costCents)}
                        </td>
                        <td className="py-3 px-4 text-right font-display font-semibold text-[var(--brand)] tabular-nums">
                          {sw.marginPercent}%
                        </td>
                        <td className="py-3 px-6 text-right font-semibold text-[var(--ink)] tabular-nums">
                          {sw.servingsPossible}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
