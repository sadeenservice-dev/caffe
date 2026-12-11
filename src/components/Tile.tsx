import React, { useState } from 'react';
import { AvailabilityResult, DrinkArtKey } from '../domain/types';
import { formatCents } from '../logic/pricing';
import { DrinkArt } from './DrinkArt';
import { Marker } from './Marker';

export interface TileProps {
  title: string;
  priceCents: number;
  artKey: DrinkArtKey;
  availability: AvailabilityResult;
  qtyInOrder?: number;
  hotkeyNumber?: number;
  popular?: boolean;
  onTapTile: () => void;
  onCustomizeClick?: () => void;
  dataExplain?: string;
  dataTour?: string;
}

/**
 * Warm Hospitality Product Tile primitive:
 * - Raised 20px card (`rounded-[20px] bg-[var(--raised)] alba-e1`)
 * - Large studio DrinkArt sitting on its soft tinted backdrop shape
 * - Name in display face, price below in display face with tabular figures
 * - Whole-tile tap with 260ms gentle scale to 1.02 and back
 * - Quantity badge as a soft pill in `--brand-soft` with `--brand` text
 * - Unavailable tiles are softened (`opacity-55`) with a plain reason line, never crossed out
 */
export const Tile: React.FC<TileProps> = ({
  title,
  priceCents,
  artKey,
  availability,
  qtyInOrder = 0,
  popular = false,
  onTapTile,
  onCustomizeClick,
  dataExplain,
  dataTour,
}) => {
  const [confirmingAdd, setConfirmingAdd] = useState(false);
  const isUnavailable =
    availability.status === 'UNAVAILABLE' || availability.status === 'PAUSED';

  const handleTileClick = () => {
    if (isUnavailable) return;
    setConfirmingAdd(true);
    setTimeout(() => setConfirmingAdd(false), 260);
    onTapTile();
  };

  return (
    <div
      data-pos-tile="true"
      data-explain={dataExplain}
      data-tour={dataTour}
      style={{
        transitionDuration: 'var(--dur-tile-add)',
        transitionTimingFunction: 'var(--ease-alba)',
      }}
      className={`group relative flex flex-col justify-between rounded-[20px] bg-[var(--raised)] alba-e1 transition-all ${
        confirmingAdd ? 'scale-[1.02]' : ''
      } ${
        isUnavailable
          ? 'opacity-55'
          : 'hover:-translate-y-[1px] hover:shadow-[var(--shadow-e2)]'
      } ${
        qtyInOrder > 0
          ? 'bg-[var(--brand-soft)] shadow-[inset_0_0_0_2px_var(--brand)]'
          : ''
      }`}
    >
      <button
        type="button"
        data-pos-tile="true"
        onClick={handleTileClick}
        disabled={isUnavailable}
        aria-label={`${title}, ${formatCents(priceCents)}, ${
          availability.status === 'PAUSED'
            ? `Paused: ${availability.reason || 'Paused for rush'}`
            : availability.status === 'UNAVAILABLE'
            ? `Unavailable: ${availability.reason || 'Out of stock'}`
            : availability.status === 'LOW'
            ? `Low stock: ${availability.reason}`
            : 'Available'
        }${qtyInOrder > 0 ? `, ${qtyInOrder} in order` : ''}`}
        className="w-full text-left p-4 sm:p-5 flex flex-col gap-3 cursor-pointer disabled:cursor-not-allowed min-h-[188px]"
      >
        {/* Top row: quiet availability marker or caramel Popular highlight + soft quantity pill */}
        <div className="flex items-center justify-between gap-2 w-full min-h-[24px]">
          <div>
            {availability.status === 'LOW' ? (
              <Marker
                kind="low"
                label={
                  availability.reason ||
                  `${availability.servingsRemaining} left`
                }
              />
            ) : availability.status === 'PAUSED' ? (
              <Marker
                kind="paused"
                label={availability.reason || 'Paused during rush'}
              />
            ) : availability.status === 'UNAVAILABLE' ? (
              <Marker
                kind="unavailable"
                label={availability.reason || 'Restocking soon'}
              />
            ) : popular ? (
              <span className="text-[13px] font-medium text-[var(--caramel)]">
                Popular
              </span>
            ) : (
              <Marker kind="available" label="Available" />
            )}
          </div>

          {qtyInOrder > 0 && (
            <span
              className="px-2.5 py-0.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] font-display text-[13px] font-semibold tabular-nums shadow-[inset_0_0_0_1px_var(--brand)]"
              aria-label={`${qtyInOrder} in ticket`}
            >
              {qtyInOrder} in order
            </span>
          )}
        </div>

        {/* Center: large studio DrinkArt on its organic tinted backdrop */}
        <div className="w-full py-1 flex items-center justify-center">
          <DrinkArt artKey={artKey} className="w-24 h-24 sm:w-28 sm:h-28" />
        </div>

        {/* Bottom: Product name in display face + price below */}
        <div className="flex flex-col gap-0.5 w-full pt-1">
          <span className="font-display font-semibold text-[16px] sm:text-[17px] text-[var(--ink)] leading-snug">
            {title}
          </span>
          <div className="flex items-center justify-between gap-2">
            <span className="font-display font-semibold text-[15px] text-[var(--ink-2)] tabular-nums">
              {formatCents(priceCents)}
            </span>
            {isUnavailable && availability.reason && (
              <span className="text-[13px] text-[var(--muted)] truncate">
                {availability.reason}
              </span>
            )}
          </div>
        </div>
      </button>

      {/* Quiet secondary customize button */}
      {onCustomizeClick && !isUnavailable && (
        <div className="px-4 sm:px-5 pb-3.5 pt-0 flex justify-end">
          <button
            type="button"
            data-pos-tile="true"
            onClick={(e) => {
              e.stopPropagation();
              onCustomizeClick();
            }}
            aria-label={`Customize ${title}`}
            className="text-[13px] font-medium text-[var(--muted)] hover:text-[var(--ink)] py-1 px-2.5 rounded-full hover:bg-[var(--surface-2)] min-h-[34px] cursor-pointer transition-colors"
          >
            Customize
          </button>
        </div>
      )}
    </div>
  );
};
