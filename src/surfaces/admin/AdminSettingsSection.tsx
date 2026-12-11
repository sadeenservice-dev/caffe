import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Marker } from '../../components/Marker';
import { api, selectors, useAlbaState } from '../../data/api';
import { formatCents } from '../../logic/pricing';
import { waitEstimate } from '../../logic/waitEstimate';
import {
  clearFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '../../utils/preferences';

const SETTINGS_DRAFT_KEY = 'admin_settings';

interface SettingsDraft {
  brandName: string;
  locationName: string;
  openHourStr: string;
  closeHourStr: string;
  targetCoverDaysStr: string;
  taxPercentStr: string;
  discrepancyThresholdDollarsStr: string;
  baseSetupSecStr: string;
  parallelismStr: string;
  rushThresholdItemsStr: string;
  rushMultiplierStr: string;
}

export const AdminSettingsSection: React.FC = () => {
  const state = useAlbaState();
  const cfg = state.config;

  const defaultFromConfig = (): SettingsDraft => ({
    brandName: cfg.brandName,
    locationName: cfg.locationName,
    openHourStr: String(cfg.customerQr.openingHourUtc ?? 6),
    closeHourStr: String(cfg.customerQr.closingHourUtc ?? 20),
    targetCoverDaysStr: String(cfg.targetCoverDays ?? 7),
    taxPercentStr: (cfg.defaultTaxRateBasisPoints / 100).toFixed(2),
    discrepancyThresholdDollarsStr: (
      cfg.shiftDiscrepancyNoteThresholdCents / 100
    ).toFixed(2),
    baseSetupSecStr: String(cfg.waitEngine.handoffBufferSeconds),
    parallelismStr: String(cfg.waitEngine.parallelismEfficiency),
    rushThresholdItemsStr: String(cfg.waitEngine.rushQueueThresholdItems),
    rushMultiplierStr: String(cfg.waitEngine.rushMultiplier),
  });

  const initialDraft = loadFormDraft<SettingsDraft>(SETTINGS_DRAFT_KEY);

  const [restoredDraftBanner, setRestoredDraftBanner] = useState<boolean>(() =>
    Boolean(initialDraft)
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Form fields
  const [brandName, setBrandName] = useState(
    initialDraft?.brandName ?? cfg.brandName
  );
  const [locationName, setLocationName] = useState(
    initialDraft?.locationName ?? cfg.locationName
  );
  const [openHourStr, setOpenHourStr] = useState(
    initialDraft?.openHourStr ?? String(cfg.customerQr.openingHourUtc ?? 6)
  );
  const [closeHourStr, setCloseHourStr] = useState(
    initialDraft?.closeHourStr ?? String(cfg.customerQr.closingHourUtc ?? 20)
  );
  const [targetCoverDaysStr, setTargetCoverDaysStr] = useState(
    initialDraft?.targetCoverDaysStr ?? String(cfg.targetCoverDays ?? 7)
  );
  const [taxPercentStr, setTaxPercentStr] = useState(
    initialDraft?.taxPercentStr ??
      (cfg.defaultTaxRateBasisPoints / 100).toFixed(2)
  );
  const [discrepancyThresholdDollarsStr, setDiscrepancyThresholdDollarsStr] =
    useState(
      initialDraft?.discrepancyThresholdDollarsStr ??
        (cfg.shiftDiscrepancyNoteThresholdCents / 100).toFixed(2)
    );
  const [baseSetupSecStr, setBaseSetupSecStr] = useState(
    initialDraft?.baseSetupSecStr ??
      String(cfg.waitEngine.handoffBufferSeconds)
  );
  const [parallelismStr, setParallelismStr] = useState(
    initialDraft?.parallelismStr ??
      String(cfg.waitEngine.parallelismEfficiency)
  );
  const [rushThresholdItemsStr, setRushThresholdItemsStr] = useState(
    initialDraft?.rushThresholdItemsStr ??
      String(cfg.waitEngine.rushQueueThresholdItems)
  );
  const [rushMultiplierStr, setRushMultiplierStr] = useState(
    initialDraft?.rushMultiplierStr ?? String(cfg.waitEngine.rushMultiplier)
  );

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportedJsonPreview, setExportedJsonPreview] = useState<string | null>(
    null
  );
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Sync from store only when config changes externally and no active draft differs
  useEffect(() => {
    const draft = loadFormDraft<SettingsDraft>(SETTINGS_DRAFT_KEY);
    if (draft) return;
    const def = defaultFromConfig();
    setBrandName(def.brandName);
    setLocationName(def.locationName);
    setOpenHourStr(def.openHourStr);
    setCloseHourStr(def.closeHourStr);
    setTargetCoverDaysStr(def.targetCoverDaysStr);
    setTaxPercentStr(def.taxPercentStr);
    setDiscrepancyThresholdDollarsStr(def.discrepancyThresholdDollarsStr);
    setBaseSetupSecStr(def.baseSetupSecStr);
    setParallelismStr(def.parallelismStr);
    setRushThresholdItemsStr(def.rushThresholdItemsStr);
    setRushMultiplierStr(def.rushMultiplierStr);
  }, [cfg]);

  // Auto-save form draft on edits
  const persistDraft = (overrides: Partial<SettingsDraft>) => {
    saveFormDraft<SettingsDraft>(SETTINGS_DRAFT_KEY, {
      brandName,
      locationName,
      openHourStr,
      closeHourStr,
      targetCoverDaysStr,
      taxPercentStr,
      discrepancyThresholdDollarsStr,
      baseSetupSecStr,
      parallelismStr,
      rushThresholdItemsStr,
      rushMultiplierStr,
      ...overrides,
    });
  };

  const handleDiscardDraft = () => {
    clearFormDraft(SETTINGS_DRAFT_KEY);
    const def = defaultFromConfig();
    setBrandName(def.brandName);
    setLocationName(def.locationName);
    setOpenHourStr(def.openHourStr);
    setCloseHourStr(def.closeHourStr);
    setTargetCoverDaysStr(def.targetCoverDaysStr);
    setTaxPercentStr(def.taxPercentStr);
    setDiscrepancyThresholdDollarsStr(def.discrepancyThresholdDollarsStr);
    setBaseSetupSecStr(def.baseSetupSecStr);
    setParallelismStr(def.parallelismStr);
    setRushThresholdItemsStr(def.rushThresholdItemsStr);
    setRushMultiplierStr(def.rushMultiplierStr);
    setRestoredDraftBanner(false);
  };

  // Live preview of waitEstimate using draft parameters against current queue
  const currentWait = selectors.selectLiveWaitEstimate(state, false);
  const previewWait = waitEstimate(
    selectors.selectOpenTicketsWithLines(state),
    state.staff,
    state.now,
    [],
    {
      ...cfg.waitEngine,
      handoffBufferSeconds: Math.max(
        5,
        Math.round(Number(baseSetupSecStr) || 35)
      ),
      parallelismEfficiency: Math.min(
        1,
        Math.max(0.2, Number(parallelismStr) || 0.85)
      ),
      rushQueueThresholdItems: Math.max(
        2,
        Math.round(Number(rushThresholdItemsStr) || 5)
      ),
      rushMultiplier: Math.max(1, Number(rushMultiplierStr) || 1.35),
    }
  );

  const handleSaveSettings = async () => {
    setErrorMsg(null);
    setFeedbackMsg(null);

    const taxBps = Math.round((Number(taxPercentStr) || 0) * 100);
    const discCents = Math.round(
      (Number(discrepancyThresholdDollarsStr) || 0) * 100
    );
    const openHr = Math.round(Number(openHourStr) || 6);
    const closeHr = Math.round(Number(closeHourStr) || 20);

    const res = await api.updateSettings({
      brandName: brandName.trim(),
      locationName: locationName.trim(),
      targetCoverDays: Math.max(
        1,
        Math.round(Number(targetCoverDaysStr) || 7)
      ),
      defaultTaxRateBasisPoints: taxBps,
      shiftDiscrepancyNoteThresholdCents: discCents,
      customerQr: {
        ...cfg.customerQr,
        openingHourUtc: openHr,
        closingHourUtc: closeHr,
      },
      weekdayHours: cfg.weekdayHours.map((w) => ({
        ...w,
        openHourUtc: openHr,
        closeHourUtc: closeHr,
      })),
      waitEngine: {
        ...cfg.waitEngine,
        handoffBufferSeconds: Math.round(Number(baseSetupSecStr) || 35),
        parallelismEfficiency: Number(parallelismStr) || 0.85,
        rushQueueThresholdItems: Math.round(
          Number(rushThresholdItemsStr) || 5
        ),
        rushMultiplier: Number(rushMultiplierStr) || 1.35,
      },
    });

    if (!res.ok) {
      setErrorMsg(res.error || 'Could not save settings.');
      return;
    }

    clearFormDraft(SETTINGS_DRAFT_KEY);
    setRestoredDraftBanner(false);
    setFeedbackMsg(
      'Settings saved and applied across counter, barista display, and guest menu.'
    );
  };

  const handleUndoSettings = async () => {
    setErrorMsg(null);
    const res = await api.undoSettingsUpdate();
    if (res.ok) {
      clearFormDraft(SETTINGS_DRAFT_KEY);
      setRestoredDraftBanner(false);
      setFeedbackMsg('Reverted settings to previous snapshot.');
    } else {
      setErrorMsg(res.error || 'No settings snapshot available to undo.');
    }
  };

  const handleExportStateJson = () => {
    const json = JSON.stringify(
      {
        brandName: state.config.brandName,
        exportedAt: new Date(state.now).toISOString(),
        productsCount: state.products.length,
        ingredientsCount: Object.keys(state.ingredients).length,
        liveOrdersCount: state.orders.length,
        auditLogCount: state.auditLog.length,
        config: state.config,
      },
      null,
      2
    );
    setExportedJsonPreview(json);
  };

  const q = searchQuery.trim().toLowerCase();
  const sectionVisibility = useMemo(() => {
    if (!q) {
      return { hours: true, tax: true, wait: true, advanced: true };
    }
    return {
      hours:
        'café hours identity brand name location opening closing cover days'.includes(
          q
        ) ||
        brandName.toLowerCase().includes(q) ||
        locationName.toLowerCase().includes(q),
      tax: 'taxes cash drawer sales tax rate discrepancy threshold currency'.includes(
        q
      ),
      wait: 'prep time wait estimate rush detection setup parallelism multiplier'.includes(
        q
      ),
      advanced: 'advanced demo reset export state snapshot'.includes(q),
    };
  }, [q, brandName, locationName]);

  return (
    <div className="max-w-3xl space-y-6">
      {errorMsg && (
        <div className="p-4 rounded-[18px] bg-[var(--danger)]/12 text-[14px] text-[var(--danger)] font-medium">
          {errorMsg}
        </div>
      )}
      {feedbackMsg && (
        <div className="p-4 rounded-[18px] bg-[var(--brand-soft)] text-[14px] text-[var(--brand)] flex flex-wrap items-center justify-between gap-3">
          <span>{feedbackMsg}</span>
          {state.settingsUndoSnapshot && (
            <Button variant="secondary" size="sm" onClick={handleUndoSettings}>
              Undo last save
            </Button>
          )}
        </div>
      )}
      {restoredDraftBanner && (
        <div className="p-4 rounded-[18px] bg-[var(--surface-2)] text-[14px] text-[var(--ink)] flex flex-wrap items-center justify-between gap-3">
          <span>Restored draft from your earlier edits.</span>
          <Button variant="secondary" size="sm" onClick={handleDiscardDraft}>
            Discard draft
          </Button>
        </div>
      )}

      {/* Search & Primary Save Bar */}
      <div className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 flex flex-wrap items-center justify-between gap-4">
        <div className="flex-1 min-w-[220px]">
          <label htmlFor="settings-search" className="sr-only">
            Search settings
          </label>
          <input
            id="settings-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search settings (hours, tax, wait, reset...)"
            className="w-full min-h-[44px] px-4 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
          />
        </div>
        <div className="flex items-center gap-2.5">
          {state.settingsUndoSnapshot && (
            <Button variant="secondary" size="sm" onClick={handleUndoSettings}>
              Undo
            </Button>
          )}
          <Button variant="primary" size="md" onClick={handleSaveSettings}>
            Save settings
          </Button>
        </div>
      </div>

      {/* 1. Café hours & identity */}
      {sectionVisibility.hours && (
        <section className="p-6 rounded-[28px] bg-[var(--raised)] alba-e1 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
              Café hours & identity
            </h2>
            <Marker kind="available" label="Live across all screens" />
          </div>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Café brand name
            </span>
            <input
              type="text"
              value={brandName}
              onChange={(e) => {
                setBrandName(e.target.value);
                persistDraft({ brandName: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Location label
            </span>
            <input
              type="text"
              value={locationName}
              onChange={(e) => {
                setLocationName(e.target.value);
                persistDraft({ locationName: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Opening hour (0–22)
            </span>
            <input
              type="number"
              min={0}
              max={22}
              value={openHourStr}
              onChange={(e) => {
                setOpenHourStr(e.target.value);
                persistDraft({ openHourStr: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Closing hour (1–24)
            </span>
            <input
              type="number"
              min={1}
              max={24}
              value={closeHourStr}
              onChange={(e) => {
                setCloseHourStr(e.target.value);
                persistDraft({ closeHourStr: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Target stock cover (days)
            </span>
            <input
              type="number"
              min={1}
              max={30}
              value={targetCoverDaysStr}
              onChange={(e) => {
                setTargetCoverDaysStr(e.target.value);
                persistDraft({ targetCoverDaysStr: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>
        </section>
      )}

      {/* 2. Taxes & cash drawer */}
      {sectionVisibility.tax && (
        <section className="p-6 rounded-[28px] bg-[var(--raised)] alba-e1 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
              Taxes & cash drawer
            </h2>
            <span className="text-[13px] text-[var(--muted)]">
              Currency: {cfg.currencyCode}
            </span>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Sales tax rate (%)
            </span>
            <input
              type="number"
              step="0.05"
              min={0}
              max={30}
              value={taxPercentStr}
              onChange={(e) => {
                setTaxPercentStr(e.target.value);
                persistDraft({ taxPercentStr: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Require cash count note when difference exceeds ($)
            </span>
            <input
              type="number"
              step="0.50"
              min={0}
              value={discrepancyThresholdDollarsStr}
              onChange={(e) => {
                setDiscrepancyThresholdDollarsStr(e.target.value);
                persistDraft({
                  discrepancyThresholdDollarsStr: e.target.value,
                });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <div className="p-4 rounded-[18px] bg-[var(--surface)] text-[14px] text-[var(--ink-2)] space-y-1">
            <div>
              Active sales tax:{' '}
              <strong className="text-[var(--ink)]">
                {(cfg.defaultTaxRateBasisPoints / 100).toFixed(2)}%
              </strong>
            </div>
            <div>
              Note required above:{' '}
              <strong className="text-[var(--ink)]">
                {formatCents(cfg.shiftDiscrepancyNoteThresholdCents)}
              </strong>
            </div>
          </div>
        </section>
      )}

      {/* 3. Prep time & wait estimate */}
      {sectionVisibility.wait && (
        <section className="p-6 rounded-[28px] bg-[var(--raised)] alba-e1 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
              Prep time & wait estimate
            </h2>
            <Marker
              kind="available"
              label={`Preview: ${previewWait.formattedRange}`}
            />
          </div>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Base setup per ticket (seconds)
            </span>
            <input
              type="number"
              min={5}
              max={300}
              value={baseSetupSecStr}
              onChange={(e) => {
                setBaseSetupSecStr(e.target.value);
                persistDraft({ baseSetupSecStr: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Extra barista teamwork factor (0.2–1.0)
            </span>
            <input
              type="number"
              step="0.02"
              min={0.2}
              max={1.0}
              value={parallelismStr}
              onChange={(e) => {
                setParallelismStr(e.target.value);
                persistDraft({ parallelismStr: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Rush alert threshold (open items)
            </span>
            <input
              type="number"
              min={2}
              max={40}
              value={rushThresholdItemsStr}
              onChange={(e) => {
                setRushThresholdItemsStr(e.target.value);
                persistDraft({ rushThresholdItemsStr: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Rush wait multiplier (1.0–3.0×)
            </span>
            <input
              type="number"
              step="0.02"
              min={1.0}
              max={3.0}
              value={rushMultiplierStr}
              onChange={(e) => {
                setRushMultiplierStr(e.target.value);
                persistDraft({ rushMultiplierStr: e.target.value });
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-[15px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <div className="p-4 rounded-[18px] bg-[var(--surface)] text-[14px] flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--ink-2)]">Live wait comparison:</span>
            <span>
              Saved: <strong>{currentWait.formattedRange}</strong> → Draft:{' '}
              <strong className="text-[var(--brand)]">
                {previewWait.formattedRange}
              </strong>
            </span>
          </div>
        </section>
      )}

      {/* 4. Advanced & demo reset */}
      {sectionVisibility.advanced && (
        <section className="p-6 rounded-[28px] bg-[var(--raised)] alba-e1 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
              Advanced & demo reset
            </h2>
            <span className="text-[13px] text-[var(--muted)]">
              Starting time: Tuesday 08:10
            </span>
          </div>

          <p className="text-[14px] text-[var(--ink-2)] leading-relaxed">
            Resetting clears any orders, stock deliveries, refunds, and setting
            edits made in this session and returns the café to Tuesday 08:10.
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="danger"
              size="sm"
              onClick={() => setResetConfirmOpen(true)}
            >
              Reset café demo
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportStateJson}
            >
              View café snapshot
            </Button>
          </div>

          {exportedJsonPreview && (
            <pre className="p-4 rounded-[20px] bg-[var(--surface)] font-mono text-[13px] text-[var(--ink)] overflow-x-auto max-h-40">
              {exportedJsonPreview}
            </pre>
          )}
        </section>
      )}

      {!sectionVisibility.hours &&
        !sectionVisibility.tax &&
        !sectionVisibility.wait &&
        !sectionVisibility.advanced && (
          <div className="p-6 rounded-[28px] bg-[var(--raised)] text-center text-[14px] text-[var(--muted)]">
            No settings matched “{searchQuery}”.
          </div>
        )}

      <Dialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Reset café to Tuesday 08:10?"
        description="This clears all orders, payments, deliveries, and edits made in this session and restores the morning starting seed. This cannot be undone."
        confirmLabel="Reset café demo"
        cancelLabel="Keep current state"
        variant="danger"
        onConfirm={() => {
          clearFormDraft(SETTINGS_DRAFT_KEY);
          setRestoredDraftBanner(false);
          api.resetDemo();
          setResetConfirmOpen(false);
          setFeedbackMsg('Café state reset to Tuesday 08:10.');
        }}
      />
    </div>
  );
};
