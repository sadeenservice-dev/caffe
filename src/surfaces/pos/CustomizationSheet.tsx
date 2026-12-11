import React, { useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import { DrinkArt, MilkTone } from '../../components/DrinkArt';
import { Field } from '../../components/Field';
import { Marker } from '../../components/Marker';
import { Sheet } from '../../components/Sheet';
import { Stepper } from '../../components/Stepper';
import { AddLineInput, selectors, useAlbaState } from '../../data/api';
import {
  AllergyFlag,
  DrinkSizeName,
  ModifierOptionId,
  OrderLine,
  Product,
} from '../../domain/types';
import { calculateUnitPriceCents, formatCents } from '../../logic/pricing';
import {
  getProductOptionDefaults,
  setProductOptionDefaults,
} from '../../utils/preferences';

export interface CustomizationSheetProps {
  open: boolean;
  product: Product | null;
  editingLine?: OrderLine | null;
  isSentLineInProgress?: boolean;
  onClose: () => void;
  onSubmit: (
    input: AddLineInput,
    editingLineId?: OrderLine['id'],
    confirmStartedEdit?: boolean
  ) => void;
}

const QUICK_NOTE_CHIPS = ['Less sugar', 'Extra hot', 'No ice', 'Light foam'];
const ALLERGY_OPTIONS: AllergyFlag[] = [
  'None',
  'Nut',
  'Dairy',
  'Gluten',
  'Other',
];

const PRIMARY_GROUP_CODES = new Set(['SIZE', 'MILK', 'TEMPERATURE']);

/**
 * Guided Customization Sheet for Cashier POS.
 * Progressive disclosure:
 * - Size, Milk, and Temperature shown first with smart defaults
 * - Shots, Syrups, Extras, and Barista Note collapsed under "More options"
 * - Allergy kept as one compact row with "No allergy flag" preselected
 * - Remembers the cashier's last option picks per product during the session
 */
export const CustomizationSheet: React.FC<CustomizationSheetProps> = ({
  open,
  product,
  editingLine = null,
  isSentLineInProgress = false,
  onClose,
  onSubmit,
}) => {
  const state = useAlbaState();

  const [selectedOptionIds, setSelectedOptionIds] = useState<
    ModifierOptionId[]
  >([]);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [allergyFlag, setAllergyFlag] = useState<AllergyFlag>('None');
  const [allergyOtherText, setAllergyOtherText] = useState('');
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [validationErrors, setValidationErrors] = useState<
    Record<string, string>
  >({});
  const [confirmStartedWarning, setConfirmStartedWarning] = useState(false);

  useEffect(() => {
    if (!product || !open) return;
    setValidationErrors({});
    setConfirmStartedWarning(false);

    const groups = selectors.selectProductModifierGroups(state, product.id);

    if (editingLine) {
      const existingIds = editingLine.selectedOptions.map((o) => o.optionId);
      setSelectedOptionIds(existingIds);
      setQty(editingLine.qty);
      setNote(editingLine.note);
      setAllergyFlag(editingLine.allergyFlag);
      setAllergyOtherText(editingLine.allergyOtherText || '');
      const hasSecondarySelection =
        Boolean(editingLine.note.trim()) ||
        groups.some(
          (g) =>
            !PRIMARY_GROUP_CODES.has(g.group.code) &&
            g.options.some((o) => existingIds.includes(o.id))
        );
      setShowMoreOptions(hasSecondarySelection);
      return;
    }

    const remembered = getProductOptionDefaults(product.id);
    if (remembered && remembered.length > 0) {
      const validRemembered = remembered.filter((id) => {
        const avail = selectors.selectModifierOptionAvailability(
          state,
          id,
          'Medium'
        );
        return avail.status !== 'UNAVAILABLE';
      });
      if (validRemembered.length > 0) {
        setSelectedOptionIds(validRemembered);
        setQty(1);
        setNote('');
        setAllergyFlag('None');
        setAllergyOtherText('');
        setShowMoreOptions(false);
        return;
      }
    }

    const defaults: ModifierOptionId[] = [];
    for (const g of groups) {
      if (g.defaultOptionId) {
        const defaultOpt = g.options.find((o) => o.id === g.defaultOptionId);
        if (defaultOpt && defaultOpt.availability.status !== 'UNAVAILABLE') {
          defaults.push(g.defaultOptionId);
        } else {
          const fallbackOpt = g.options.find(
            (o) => o.availability.status !== 'UNAVAILABLE'
          );
          if (fallbackOpt && g.required) {
            defaults.push(fallbackOpt.id);
          }
        }
      }
    }
    setSelectedOptionIds(defaults);
    setQty(1);
    setNote('');
    setAllergyFlag('None');
    setAllergyOtherText('');
    setShowMoreOptions(false);
  }, [product?.id, editingLine?.id, open]);

  if (!product) return null;

  const groups = selectors.selectProductModifierGroups(state, product.id);
  const primaryGroups = groups.filter((g) =>
    PRIMARY_GROUP_CODES.has(g.group.code)
  );
  const secondaryGroups = groups.filter(
    (g) => !PRIMARY_GROUP_CODES.has(g.group.code)
  );

  const selectedOptionObjects = selectedOptionIds
    .map((id) => state.modifierOptions.find((o) => o.id === id))
    .filter((o): o is NonNullable<typeof o> => Boolean(o));

  const secondaryActiveCount =
    secondaryGroups.reduce(
      (sum, g) =>
        sum +
        g.options.filter(
          (o) =>
            selectedOptionIds.includes(o.id) && o.id !== g.defaultOptionId
        ).length,
      0
    ) + (note.trim() ? 1 : 0);

  // Derive visual properties for live DrinkArt preview
  const sizeOpt = selectedOptionObjects.find((o) => o.groupCode === 'SIZE');
  const liveSize: DrinkSizeName =
    sizeOpt?.name === 'Small' ||
    sizeOpt?.name === 'Medium' ||
    sizeOpt?.name === 'Large'
      ? sizeOpt.name
      : 'Medium';

  const milkOpt = selectedOptionObjects.find((o) => o.groupCode === 'MILK');
  const liveMilk: MilkTone = milkOpt?.name.includes('Oat')
    ? 'Oat'
    : milkOpt?.name.includes('Almond')
    ? 'Almond'
    : milkOpt?.name.includes('Skim')
    ? 'Skim'
    : 'Whole';

  const tempOpt = selectedOptionObjects.find(
    (o) => o.groupCode === 'TEMPERATURE'
  );
  const liveTemp: 'Hot' | 'Iced' =
    tempOpt?.name === 'Iced'
      ? 'Iced'
      : tempOpt?.name === 'Hot'
      ? 'Hot'
      : product.defaultTemperature;

  const unitPriceCents = calculateUnitPriceCents(
    product.basePriceCents,
    selectedOptionObjects
  );
  const lineTotalCents = unitPriceCents * qty;

  const prepDeltaSeconds = selectedOptionObjects.reduce(
    (sum, o) => sum + o.prepSecondsDelta,
    0
  );
  const totalUnitPrepSeconds = Math.max(
    15,
    product.prepSeconds + prepDeltaSeconds
  );

  const configAvail = selectors.selectProductAvailability(
    state,
    product.id,
    liveSize,
    selectedOptionIds
  );

  const toggleOption = (
    groupId: string,
    maxChoices: number,
    optionId: ModifierOptionId,
    isUnavailable: boolean
  ) => {
    if (isUnavailable) return;
    setValidationErrors((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });

    const groupOptionIds =
      groups
        .find((g) => g.group.id === groupId)
        ?.options.map((o) => o.id) || [];

    if (maxChoices === 1) {
      const withoutGroup = selectedOptionIds.filter(
        (id) => !groupOptionIds.includes(id)
      );
      setSelectedOptionIds([...withoutGroup, optionId]);
    } else {
      if (selectedOptionIds.includes(optionId)) {
        setSelectedOptionIds(
          selectedOptionIds.filter((id) => id !== optionId)
        );
      } else {
        const currentInGroup = selectedOptionIds.filter((id) =>
          groupOptionIds.includes(id)
        );
        if (currentInGroup.length >= maxChoices) {
          const toDrop = currentInGroup[0];
          setSelectedOptionIds([
            ...selectedOptionIds.filter((id) => id !== toDrop),
            optionId,
          ]);
        } else {
          setSelectedOptionIds([...selectedOptionIds, optionId]);
        }
      }
    }
  };

  const handlePrimaryAction = () => {
    const nextErrors: Record<string, string> = {};
    for (const g of groups) {
      const chosenInGroup = g.options.filter((o) =>
        selectedOptionIds.includes(o.id)
      );
      const depletedChoice = chosenInGroup.find(
        (o) =>
          selectors.selectModifierOptionAvailability(state, o.id, liveSize)
            .status === 'UNAVAILABLE'
      );
      if (depletedChoice) {
        nextErrors[g.group.id] = `${depletedChoice.name} ran out (${
          depletedChoice.availability.reason || 'Out of stock'
        }). Choose another ${g.group.name.toLowerCase()}.`;
        continue;
      }

      if (g.required && chosenInGroup.length < Math.max(1, g.group.minChoices)) {
        nextErrors[g.group.id] = `Select a ${g.group.name.toLowerCase()} option.`;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setValidationErrors(nextErrors);
      if (secondaryGroups.some((g) => Boolean(nextErrors[g.group.id]))) {
        setShowMoreOptions(true);
      }
      return;
    }

    if (configAvail.status === 'UNAVAILABLE') {
      setValidationErrors({
        global: configAvail.reason || 'Selected configuration is out of stock.',
      });
      return;
    }

    if (isSentLineInProgress && !confirmStartedWarning) {
      setConfirmStartedWarning(true);
      return;
    }

    setProductOptionDefaults(product.id, selectedOptionIds);

    onSubmit(
      {
        productId: product.id,
        qty,
        selectedOptionIds,
        note,
        allergyFlag,
        allergyOtherText:
          allergyFlag === 'Other' ? allergyOtherText : undefined,
      },
      editingLine?.id,
      true
    );
  };

  const renderGroup = (
    groupObj: (typeof groups)[number]
  ) => {
    const { group, required, options } = groupObj;
    const groupError = validationErrors[group.id];
    const isSizeGroup = group.code === 'SIZE';
    return (
      <div key={group.id} className="space-y-2.5">
        <div className="flex items-baseline justify-between">
          <div className="flex items-center gap-2">
            <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
              {group.name}
            </h3>
            <span className="text-[13px] text-[var(--muted)]">
              {required
                ? 'Required'
                : group.maxChoices > 1
                ? `Up to ${group.maxChoices}`
                : 'Optional'}
            </span>
          </div>
          {required && (
            <button
              type="button"
              onClick={() => {
                const grpIds = options.map((o) => o.id);
                setSelectedOptionIds((prev) =>
                  prev.filter((id) => !grpIds.includes(id))
                );
              }}
              className="text-[13px] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              Clear choice
            </button>
          )}
        </div>

        {groupError && (
          <p
            role="alert"
            className="text-[13px] font-medium text-[var(--danger)]"
          >
            {groupError}
          </p>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {options.map((opt) => {
            const liveOptAvail = selectors.selectModifierOptionAvailability(
              state,
              opt.id,
              liveSize
            );
            const isSelected = selectedOptionIds.includes(opt.id);
            const isOut = liveOptAvail.status === 'UNAVAILABLE';

            return (
              <button
                key={opt.id}
                type="button"
                disabled={isOut}
                onClick={() =>
                  toggleOption(group.id, group.maxChoices, opt.id, isOut)
                }
                aria-pressed={isSelected}
                className={`min-h-[58px] p-3.5 rounded-[14px] text-left transition-all flex flex-col justify-between cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  isSelected
                    ? isSizeGroup
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--caramel)] font-medium'
                      : 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)] font-medium'
                    : 'bg-[var(--raised)] text-[var(--ink)] alba-e1 hover:bg-[var(--surface-2)]'
                }`}
              >
                <div className="flex items-baseline justify-between gap-1.5 w-full">
                  <span className="text-[14px] truncate">{opt.name}</span>
                  <span className="text-[13px] text-[var(--muted)] tabular-nums shrink-0">
                    {opt.priceDeltaCents > 0
                      ? formatCents(opt.priceDeltaCents, true)
                      : 'Included'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1 w-full pt-1">
                  {isOut ? (
                    <span className="text-[13px] text-[var(--danger)] font-medium">
                      {liveOptAvail.reason || 'Out'}
                    </span>
                  ) : liveOptAvail.status === 'LOW' ? (
                    <span className="text-[13px] text-[var(--warn)]">
                      {liveOptAvail.servingsRemaining} left
                    </span>
                  ) : (
                    <span className="text-[13px] text-[var(--muted)]">
                      {opt.shortLabel}
                    </span>
                  )}

                  {opt.prepSecondsDelta !== 0 && (
                    <span className="text-[13px] text-[var(--muted)]">
                      {opt.prepSecondsDelta > 0
                        ? `+${opt.prepSecondsDelta}s`
                        : `${opt.prepSecondsDelta}s`}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editingLine ? `Edit ${product.name}` : `Customize ${product.name}`}
      subtitle={`Base ${formatCents(product.basePriceCents)} · ${
        product.station === 'BAR' ? 'Espresso bar' : 'Kitchen pass'
      }`}
      dataExplain="customization-live-price"
      footer={
        <div className="space-y-3">
          {isSentLineInProgress && confirmStartedWarning && (
            <div
              role="alert"
              data-explain="ticket-modified-warning"
              className="p-3.5 rounded-[14px] bg-[rgba(166,74,59,0.1)] space-y-1.5"
            >
              <Marker
                kind="modified"
                label="Preparation already started at the bar"
              />
              <p className="text-[13px] text-[var(--ink)]">
                The barista has already started this ticket. Tap{' '}
                <strong>Confirm update & notify bar</strong> below.
              </p>
            </div>
          )}

          {validationErrors.global && (
            <p role="alert" className="text-[13px] font-medium text-[var(--danger)]">
              {validationErrors.global}
            </p>
          )}

          <div className="flex items-center justify-between gap-3">
            <Stepper
              value={qty}
              min={1}
              max={Math.max(1, configAvail.servingsRemaining)}
              onChange={setQty}
              label="Item quantity"
            />
            <span className="text-[13px] text-[var(--muted)]">Quantity</span>
          </div>

          <Button
            variant="primary"
            size="touch"
            onClick={handlePrimaryAction}
            disabled={configAvail.status === 'UNAVAILABLE'}
            disabledReason={configAvail.reason}
            className="w-full min-h-[60px] text-[16px]"
          >
            {editingLine
              ? confirmStartedWarning
                ? `Confirm update & notify bar · ${formatCents(
                    lineTotalCents
                  )}`
                : `Update item · ${formatCents(lineTotalCents)}`
              : `Add to order · ${formatCents(lineTotalCents)}`}
          </Button>
        </div>
      }
    >
      {/* Live Studio DrinkArt */}
      <div className="rounded-[20px] bg-[var(--surface-2)] p-4 sm:p-5 flex items-center gap-4 sm:gap-5">
        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-[20px] bg-[var(--raised)] alba-e1 flex items-center justify-center shrink-0">
          <DrinkArt
            artKey={product.artKey}
            size={liveSize}
            milk={liveMilk}
            temperature={liveTemp}
            className="w-20 h-20 sm:w-24 sm:h-24"
          />
        </div>
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display font-semibold text-2xl text-[var(--ink)] tabular-nums">
              {formatCents(unitPriceCents)}
            </span>
            <span className="text-[13px] text-[var(--muted)] tabular-nums">
              ~{totalUnitPrepSeconds}s prep
              {prepDeltaSeconds !== 0 && (
                <strong className="ml-1 text-[var(--ink-2)]">
                  (
                  {prepDeltaSeconds > 0
                    ? `+${prepDeltaSeconds}`
                    : prepDeltaSeconds}
                  s)
                </strong>
              )}
            </span>
          </div>
          <p className="text-[14px] text-[var(--ink-2)]">
            {selectedOptionObjects.length > 0
              ? selectedOptionObjects.map((o) => o.name).join(' · ')
              : 'Standard preparation'}
          </p>
          <div className="pt-1">
            {configAvail.status === 'AVAILABLE' && (
              <Marker kind="available" label="Ingredients in stock" />
            )}
            {configAvail.status === 'LOW' && (
              <Marker
                kind="low"
                label={
                  configAvail.reason ||
                  `${configAvail.servingsRemaining} servings left`
                }
              />
            )}
            {configAvail.status === 'UNAVAILABLE' && (
              <Marker
                kind="unavailable"
                label={configAvail.reason || 'Unavailable'}
              />
            )}
          </div>
        </div>
      </div>

      {/* Primary Option Groups: Size, Milk, Temperature */}
      {primaryGroups.map(renderGroup)}

      {/* Compact Allergy Row */}
      <div className="space-y-2 pt-3 border-t border-[var(--line)]">
        <span className="text-[13px] font-medium text-[var(--ink-2)] block">
          Allergy flag
        </span>
        <div className="flex flex-wrap gap-2">
          {ALLERGY_OPTIONS.map((flag) => {
            const active = allergyFlag === flag;
            return (
              <button
                key={flag}
                type="button"
                onClick={() => setAllergyFlag(flag)}
                className={`min-h-[42px] px-4 py-1.5 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                  active
                    ? flag === 'None'
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                      : 'bg-[var(--danger)] text-[var(--brand-ink)]'
                    : 'bg-[var(--raised)] text-[var(--ink)] alba-e1 hover:bg-[var(--surface-2)]'
                }`}
              >
                {flag === 'None' ? 'No allergy flag' : `${flag} allergy`}
              </button>
            );
          })}
        </div>
        {allergyFlag === 'Other' && (
          <Field
            label="Specify allergy"
            placeholder="e.g. Sesame, Soy, Coconut..."
            value={allergyOtherText}
            onChange={(e) => setAllergyOtherText(e.target.value)}
          />
        )}
      </div>

      {/* Progressive Disclosure: More options (Shots, Syrups, Extras, Note) */}
      <div className="pt-3 border-t border-[var(--line)] space-y-4">
        <button
          type="button"
          aria-expanded={showMoreOptions}
          onClick={() => setShowMoreOptions((v) => !v)}
          className="w-full min-h-[46px] px-4 py-2.5 rounded-[14px] bg-[var(--surface)] hover:bg-[var(--surface-2)] flex items-center justify-between text-[14px] font-medium text-[var(--ink)] cursor-pointer transition-colors"
        >
          <span>
            More options{' '}
            <span className="text-[var(--muted)] font-normal">
              (shots, syrups, extras & note)
            </span>
          </span>
          <span className="flex items-center gap-2 text-[13px] text-[var(--brand)] font-semibold">
            {secondaryActiveCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--brand-soft)]">
                {secondaryActiveCount} set
              </span>
            )}
            <span>{showMoreOptions ? 'Hide' : 'Show'}</span>
          </span>
        </button>

        {showMoreOptions && (
          <div className="space-y-5">
            {secondaryGroups.map(renderGroup)}

            <div className="space-y-2.5 pt-2 border-t border-[var(--line)]">
              <Field
                label="Barista or kitchen note"
                placeholder="e.g. Extra hot, serve with lid..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                {QUICK_NOTE_CHIPS.map((chip) => {
                  const active = note.toLowerCase().includes(chip.toLowerCase());
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        if (active) {
                          setNote(
                            note
                              .replace(new RegExp(chip, 'i'), '')
                              .replace(/,\s*,/g, ',')
                              .replace(/^,\s*|\s*,\s*$/g, '')
                              .trim()
                          );
                        } else {
                          setNote(note ? `${note}, ${chip}` : chip);
                        }
                      }}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-[14px] text-[13px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                          : 'bg-[var(--raised)] text-[var(--ink-2)] alba-e1 hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
};
