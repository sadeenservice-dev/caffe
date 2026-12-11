import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { Marker } from '../../components/Marker';
import { Sheet } from '../../components/Sheet';
import { api, selectors, useAlbaState } from '../../data/api';
import { IngredientId } from '../../domain/types';
import { formatCents } from '../../logic/pricing';

export interface ReceiveDeliverySheetProps {
  open: boolean;
  onClose: () => void;
  initialIngredientId?: IngredientId | null;
  initialDraftId?: string | null;
}

interface DeliveryLineInput {
  ingredientId: IngredientId;
  quantityStr: string;
  costPerUnitCentsStr: string;
}

export const ReceiveDeliverySheet: React.FC<ReceiveDeliverySheetProps> = ({
  open,
  onClose,
  initialIngredientId,
  initialDraftId,
}) => {
  const state = useAlbaState();
  const ingredientsList = useMemo(
    () =>
      Object.values(state.ingredients).sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
    [state.ingredients]
  );

  const [supplier, setSupplier] = useState('OatCo Barista Supply');
  const [note, setNote] = useState('');
  const [draftId, setDraftId] = useState<string | undefined>(undefined);
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `deliv-${Date.now()}`
  );
  const [lines, setLines] = useState<DeliveryLineInput[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setIdempotencyKey(
      `deliv-${state.now}-${Math.random().toString(36).slice(2, 7)}`
    );

    if (initialDraftId) {
      const draft = state.deliveryDrafts.find((d) => d.id === initialDraftId);
      if (draft) {
        setDraftId(draft.id);
        setSupplier(draft.supplier);
        setNote(draft.note || 'From suggested reorder draft');
        setLines(
          draft.lines.map((l) => ({
            ingredientId: l.ingredientId,
            quantityStr: String(l.quantity),
            costPerUnitCentsStr: String(l.costPerUnitCents),
          }))
        );
        return;
      }
    }

    setDraftId(undefined);
    if (initialIngredientId && state.ingredients[initialIngredientId]) {
      const ing = state.ingredients[initialIngredientId];
      const defaultQty =
        ing.id === ('ing-oat-milk' as IngredientId)
          ? 4400
          : Math.max(ing.reorderLevel * 2, 1000);
      setSupplier(ing.supplier || 'Primary Café Supplier');
      setNote('');
      setLines([
        {
          ingredientId: ing.id,
          quantityStr: String(defaultQty),
          costPerUnitCentsStr: String(ing.costPerUnitCents),
        },
      ]);
    } else {
      const oat = state.ingredients['ing-oat-milk' as IngredientId];
      const target = oat || ingredientsList[0];
      if (target) {
        setSupplier(target.supplier || 'OatCo Barista Supply');
        setNote('');
        setLines([
          {
            ingredientId: target.id,
            quantityStr:
              target.id === ('ing-oat-milk' as IngredientId)
                ? '4400'
                : String(Math.max(target.reorderLevel * 2, 500)),
            costPerUnitCentsStr: String(target.costPerUnitCents),
          },
        ]);
      }
    }
  }, [open, initialIngredientId, initialDraftId]);

  const handleAddLine = () => {
    const used = new Set(lines.map((l) => l.ingredientId));
    const nextIng =
      ingredientsList.find((i) => !used.has(i.id)) || ingredientsList[0];
    if (!nextIng) return;
    setLines((prev) => [
      ...prev,
      {
        ingredientId: nextIng.id,
        quantityStr: String(Math.max(nextIng.reorderLevel, 500)),
        costPerUnitCentsStr: String(nextIng.costPerUnitCents),
      },
    ]);
  };

  const handleRemoveLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleFillSuggestedReorders = () => {
    const suggested = selectors.selectSuggestedReorderList(state);
    if (suggested.length === 0) {
      setErrorMsg('All ingredients are comfortably stocked right now.');
      return;
    }
    setSupplier(suggested[0].supplier || 'Consolidated Reorder');
    setNote('Auto-filled from recent usage');
    setLines(
      suggested.map((s) => {
        const ing = state.ingredients[s.ingredientId];
        return {
          ingredientId: s.ingredientId,
          quantityStr: String(s.suggestedOrderQty),
          costPerUnitCentsStr: String(ing?.costPerUnitCents || 1),
        };
      })
    );
    setErrorMsg(null);
  };

  const impactPreview = useMemo(() => {
    const simulatedIngredients = { ...state.ingredients };
    const linePreviews: Array<{
      ingredientId: IngredientId;
      name: string;
      unit: string;
      before: number;
      added: number;
      after: number;
      lineCostCents: number;
    }> = [];

    for (const line of lines) {
      const ing = state.ingredients[line.ingredientId];
      if (!ing) continue;
      const qty = Math.max(0, Number(line.quantityStr) || 0);
      const costPerUnit = Math.max(
        0,
        Number(line.costPerUnitCentsStr) || ing.costPerUnitCents
      );
      if (qty > 0) {
        const current = simulatedIngredients[ing.id];
        simulatedIngredients[ing.id] = {
          ...current,
          onHand: current.onHand + qty,
          costPerUnitCents: costPerUnit,
        };
        linePreviews.push({
          ingredientId: ing.id,
          name: ing.name,
          unit: ing.unit,
          before: ing.onHand,
          added: qty,
          after: ing.onHand + qty,
          lineCostCents: Math.round(qty * costPerUnit),
        });
      }
    }

    const simulatedState = {
      ...state,
      ingredients: simulatedIngredients,
    };

    const restoredProducts: string[] = [];
    for (const prod of state.products) {
      if (!prod.isActive || prod.isArchived) continue;
      const beforeAv = selectors.selectProductAvailability(state, prod.id);
      const afterAv = selectors.selectProductAvailability(
        simulatedState,
        prod.id
      );
      if (
        beforeAv.status === 'UNAVAILABLE' &&
        afterAv.status !== 'UNAVAILABLE'
      ) {
        restoredProducts.push(prod.name);
      }
    }

    const oatIngBefore = state.ingredients['ing-oat-milk' as IngredientId];
    const oatIngAfter = simulatedIngredients['ing-oat-milk' as IngredientId];
    const restoresOatOption =
      oatIngBefore &&
      oatIngBefore.onHand < 220 &&
      oatIngAfter &&
      oatIngAfter.onHand >= 220;

    const totalCostCents = linePreviews.reduce(
      (acc, l) => acc + l.lineCostCents,
      0
    );

    return {
      linePreviews,
      restoredProducts,
      restoresOatOption,
      totalCostCents,
    };
  }, [state, lines]);

  const handleConfirm = async () => {
    setErrorMsg(null);
    const parsedLines = lines
      .map((l) => ({
        ingredientId: l.ingredientId,
        quantity: Math.round(Number(l.quantityStr) || 0),
        costPerUnitCents: Math.max(
          0.01,
          Number(l.costPerUnitCentsStr) || 1
        ),
      }))
      .filter((l) => l.quantity > 0);

    if (parsedLines.length === 0) {
      setErrorMsg('Enter a positive quantity for at least one ingredient.');
      return;
    }

    const res = await api.receiveDelivery({
      supplier: supplier.trim() || 'Direct Delivery',
      note: note.trim() || undefined,
      lines: parsedLines,
      idempotencyKey,
      draftId,
    });

    if (!res.ok) {
      setErrorMsg(res.error || 'Could not record delivery.');
      return;
    }

    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Receive delivery"
      subtitle="Updates stock counts and brings out-of-stock drinks back on every menu right away."
      width="lg"
      footer={
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="text-[13px] text-[var(--muted)]">
            Delivery value:{' '}
            <strong className="font-display font-semibold text-[var(--ink)]">
              {formatCents(impactPreview.totalCostCents)}
            </strong>
          </div>
          <div className="flex items-center gap-2.5">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirm}
              data-explain="receive-delivery-restores-availability"
            >
              Confirm delivery
            </Button>
          </div>
        </div>
      }
    >
      <div
        className="space-y-5"
        data-explain="receive-delivery-restores-availability"
      >
        {errorMsg && (
          <div className="p-4 rounded-[14px] bg-[var(--danger)]/15 text-[14px] text-[var(--danger)] font-medium">
            {errorMsg}
          </div>
        )}

        {/* Quick-fill shortcuts */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 p-4 rounded-[20px] bg-[var(--surface)]">
          <span className="text-[13px] text-[var(--ink-2)]">
            Quick fill from suggested reorders:
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const oat = state.ingredients['ing-oat-milk' as IngredientId];
                if (!oat) return;
                setSupplier(oat.supplier || 'OatCo Barista Supply');
                setNote('Oat milk restock');
                setLines([
                  {
                    ingredientId: oat.id,
                    quantityStr: '4400',
                    costPerUnitCentsStr: String(oat.costPerUnitCents),
                  },
                ]);
              }}
            >
              Oat milk (+4,400 ml)
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleFillSuggestedReorders}
            >
              Fill all low stock
            </Button>
          </div>
        </div>

        {/* Supplier & Note */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Supplier name
            </span>
            <input
              type="text"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="e.g. OatCo Barista Supply"
              className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Invoice / delivery note (optional)
            </span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Invoice #INV-2048"
              className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
            />
          </label>
        </div>

        {/* Delivery lines */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--line)] pb-2.5">
            <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
              Delivery lines ({lines.length})
            </h3>
            <Button variant="secondary" size="sm" onClick={handleAddLine}>
              + Add line
            </Button>
          </div>

          <div className="space-y-2.5">
            {lines.map((line, idx) => {
              const ing = state.ingredients[line.ingredientId];
              return (
                <div
                  key={`${line.ingredientId}-${idx}`}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end p-4 rounded-[20px] bg-[var(--surface)]"
                >
                  <div className="sm:col-span-5">
                    <label className="block text-[13px] text-[var(--muted)] mb-1">
                      Ingredient ({ing?.onHand ?? 0} {ing?.unit} left)
                    </label>
                    <select
                      value={line.ingredientId}
                      onChange={(e) => {
                        const nextId = e.target.value as IngredientId;
                        const nextIng = state.ingredients[nextId];
                        setLines((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ingredientId: nextId,
                                  quantityStr: String(
                                    Math.max(nextIng?.reorderLevel || 500, 500)
                                  ),
                                  costPerUnitCentsStr: String(
                                    nextIng?.costPerUnitCents || 1
                                  ),
                                }
                              : item
                          )
                        );
                      }}
                      className="w-full min-h-[44px] px-3 py-1.5 text-[14px] bg-[var(--raised)] border border-[var(--line)] rounded-[14px] text-[var(--ink)]"
                    >
                      {ingredientsList.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} ({item.onHand} {item.unit})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[13px] text-[var(--muted)] mb-1">
                      Qty received ({ing?.unit || 'unit'})
                    </label>
                    <input
                      type="number"
                      min={1}
                      step={ing?.unit === 'pcs' ? 1 : 50}
                      value={line.quantityStr}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, quantityStr: val } : item
                          )
                        );
                      }}
                      className="w-full min-h-[44px] px-3 py-1.5 text-[14px] bg-[var(--raised)] border border-[var(--line)] rounded-[14px] text-[var(--ink)] tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[13px] text-[var(--muted)] mb-1">
                      Cost / {ing?.unit || 'unit'} (¢)
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={line.costPerUnitCentsStr}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, costPerUnitCentsStr: val }
                              : item
                          )
                        );
                      }}
                      className="w-full min-h-[44px] px-3 py-1.5 text-[14px] bg-[var(--raised)] border border-[var(--line)] rounded-[14px] text-[var(--ink)] tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-1 flex justify-end">
                    {lines.length > 1 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveLine(idx)}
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

        {/* Live Availability & Stock Restoration Preview */}
        <div className="p-5 rounded-[20px] bg-[var(--surface)] space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display text-[15px] font-semibold text-[var(--ink)]">
              Stock & menu preview
            </span>
            {(impactPreview.restoredProducts.length > 0 ||
              impactPreview.restoresOatOption) && (
              <Marker
                kind="available"
                label={`Restores ${
                  impactPreview.restoredProducts.length +
                  (impactPreview.restoresOatOption ? 1 : 0)
                } menu option(s)`}
              />
            )}
          </div>

          {impactPreview.linePreviews.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)]">
              Enter quantities above to preview updated stock levels.
            </p>
          ) : (
            <div className="divide-y divide-[var(--line)] text-[14px]">
              {impactPreview.linePreviews.map((p) => (
                <div
                  key={p.ingredientId}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <span className="font-medium text-[var(--ink)]">
                    {p.name}
                  </span>
                  <div className="text-[var(--ink-2)] tabular-nums">
                    {p.before.toLocaleString()} {p.unit} +{' '}
                    <strong className="text-[var(--brand)]">
                      {p.added.toLocaleString()} {p.unit}
                    </strong>{' '}
                    →{' '}
                    <strong className="text-[var(--ink)]">
                      {p.after.toLocaleString()} {p.unit}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          )}

          {(impactPreview.restoredProducts.length > 0 ||
            impactPreview.restoresOatOption) && (
            <div className="pt-3 border-t border-[var(--line)] text-[14px] text-[var(--brand)] font-medium">
              Will automatically return to Available across counter, barista
              display, and guest menu:{' '}
              <strong>
                {[
                  ...impactPreview.restoredProducts,
                  ...(impactPreview.restoresOatOption
                    ? ['Oat milk option']
                    : []),
                ].join(', ')}
              </strong>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
};
