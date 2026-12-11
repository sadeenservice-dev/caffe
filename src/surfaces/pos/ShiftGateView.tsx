import React, { useState } from 'react';
import { Button } from '../../components/Button';
import { Numeral } from '../../components/Numeral';
import { Stepper } from '../../components/Stepper';
import { api, useAlbaState } from '../../data/api';
import { CashDenominations, StaffId } from '../../domain/types';
import { formatCents, sumDenominationsCents } from '../../logic/pricing';

const INITIAL_FLOAT_DENOMS: CashDenominations = {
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
};

const DENOM_CONFIG: {
  key: keyof CashDenominations;
  label: string;
  unitCents: number;
}[] = [
  { key: 'bills100', label: '$100 bill', unitCents: 10000 },
  { key: 'bills50', label: '$50 bill', unitCents: 5000 },
  { key: 'bills20', label: '$20 bill', unitCents: 2000 },
  { key: 'bills10', label: '$10 bill', unitCents: 1000 },
  { key: 'bills5', label: '$5 bill', unitCents: 500 },
  { key: 'bills1', label: '$1 bill', unitCents: 100 },
  { key: 'coins25', label: '25¢ quarter', unitCents: 25 },
  { key: 'coins10', label: '10¢ dime', unitCents: 10 },
  { key: 'coins5', label: '5¢ nickel', unitCents: 5 },
  { key: 'coins1', label: '1¢ penny', unitCents: 1 },
];

/**
 * Shift Gate View: rendered on #/pos when no shift is currently open.
 * Progressive disclosure: standard $250.00 float is preselected so opening takes 1 tap;
 * bill/coin adjustment expands only when needed.
 */
export const ShiftGateView: React.FC = () => {
  const state = useAlbaState();
  const cashiers = state.staff.filter(
    (s) => s.role === 'CASHIER' || s.role === 'MANAGER'
  );
  const [selectedStaffId, setSelectedStaffId] = useState<StaffId>(
    state.session.staffId || cashiers[0]?.id
  );
  const [denoms, setDenoms] = useState<CashDenominations>(INITIAL_FLOAT_DENOMS);
  const [showDenoms, setShowDenoms] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runningFloatCents = sumDenominationsCents(denoms);
  const selectedCashier = cashiers.find((c) => c.id === selectedStaffId);

  const handleOpenShift = async () => {
    setError(null);
    const res = await api.openShift({
      staffId: selectedStaffId,
      openingFloatCents: runningFloatCents,
      denominations: denoms,
    });
    if (!res.ok) {
      setError(res.error || 'Could not open shift.');
    }
  };

  return (
    <div
      className="flex-1 flex items-center justify-center p-6 sm:p-8"
      data-explain="pricing-and-shift-math"
    >
      <div className="w-full max-w-2xl rounded-[28px] bg-[var(--raised)] alba-e2 p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[var(--line)] pb-5">
          <div>
            <p className="text-[13px] font-medium text-[var(--muted)]">
              Counter shift · Drawer closed
            </p>
            <h1 className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)] mt-1">
              Open today’s register
            </h1>
            <p className="text-[15px] text-[var(--ink-2)] mt-1">
              Confirm the opening cash float to start taking orders.
            </p>
          </div>

          <div className="text-right">
            <span className="text-[13px] text-[var(--muted)] block">
              Opening float
            </span>
            <Numeral
              value={runningFloatCents}
              isCents
              className="font-display font-semibold text-3xl sm:text-4xl text-[var(--ink)]"
            />
          </div>
        </div>

        {/* Cashier selection */}
        <div className="space-y-2.5">
          <label
            htmlFor="shift-gate-cashier"
            className="text-[13px] font-medium text-[var(--ink-2)] block"
          >
            Cashier opening the drawer
          </label>
          <div className="flex flex-wrap gap-2.5" id="shift-gate-cashier">
            {cashiers.map((c) => {
              const active = c.id === selectedStaffId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedStaffId(c.id)}
                  className={`min-h-[46px] px-4 py-2 rounded-full text-[14px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                      : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* One-tap standard float + collapsible denomination counter */}
        <div className="rounded-[20px] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-display font-semibold text-[16px] text-[var(--ink)]">
                Standard float ({formatCents(sumDenominationsCents(INITIAL_FLOAT_DENOMS))})
              </div>
              <div className="text-[13px] text-[var(--muted)]">
                Pre-counted drawer preset for {selectedCashier?.name || 'cashier'}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {runningFloatCents !== sumDenominationsCents(INITIAL_FLOAT_DENOMS) && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setDenoms(INITIAL_FLOAT_DENOMS)}
                >
                  Use last float ($250.00)
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowDenoms((v) => !v)}
                aria-expanded={showDenoms}
              >
                {showDenoms ? 'Hide bills & coins' : 'Adjust bills & coins'}
              </Button>
            </div>
          </div>

          {showDenoms && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--line)]">
              {DENOM_CONFIG.map((item) => {
                const count = denoms[item.key];
                const lineCents = count * item.unitCents;
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-[16px] bg-[var(--raised)] alba-e1"
                  >
                    <div>
                      <div className="font-medium text-[15px] text-[var(--ink)]">
                        {item.label}
                      </div>
                      <div className="text-[13px] text-[var(--muted)] tabular-nums">
                        {formatCents(lineCents)}
                      </div>
                    </div>
                    <Stepper
                      value={count}
                      min={0}
                      max={200}
                      label={item.label}
                      onChange={(next) =>
                        setDenoms((prev) => ({ ...prev, [item.key]: next }))
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="text-[14px] font-medium text-[var(--danger)]">
            {error}
          </p>
        )}

        {/* Primary Action */}
        <div className="pt-1 flex items-center justify-end">
          <Button
            variant="primary"
            size="touch"
            onClick={handleOpenShift}
            className="w-full min-h-[60px] text-[16px]"
          >
            Open shift · {formatCents(runningFloatCents)}
          </Button>
        </div>
      </div>
    </div>
  );
};
