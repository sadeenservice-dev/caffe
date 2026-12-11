import React from 'react';
import { api, useAlbaState } from '../data/api';
import { SessionRole } from '../domain/types';
import { usePortfolio } from './PortfolioContext';

export interface SystemDoor {
  id: 'pos' | 'kds' | 'guest' | 'admin';
  label: string;
  roleLabel: string;
  role: SessionRole;
  route: string;
  accentNote: string;
}

export const SYSTEM_DOORS: SystemDoor[] = [
  {
    id: 'pos',
    label: 'Cashier POS',
    roleLabel: 'Counter tablet',
    role: 'CASHIER',
    route: '/pos',
    accentNote: 'Orders & drawer',
  },
  {
    id: 'kds',
    label: 'Barista Display',
    roleLabel: 'Dark-roast KDS',
    role: 'BARISTA',
    route: '/kds',
    accentNote: 'Tickets & rush',
  },
  {
    id: 'guest',
    label: 'Customer QR',
    roleLabel: 'Table 3 phone',
    role: 'GUEST',
    route: '/t/table-3',
    accentNote: 'Menu & tracker',
  },
  {
    id: 'admin',
    label: 'Manager Admin',
    roleLabel: 'Back office',
    role: 'MANAGER',
    route: '/admin/overview',
    accentNote: 'Stock & recipes',
  },
];

export const SystemMapSvg: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const state = useAlbaState();
  const portfolio = usePortfolio();

  // explain:start system-map
  const openTicketCount = state.tickets.filter((t) => t.status !== 'DONE').length;
  const openOrderCount = state.orders.filter(
    (o) => o.status !== 'CLOSED' && o.status !== 'VOIDED'
  ).length;
  const latestOrigin = state.events[0]?.surfaceOrigin || 'POS';

  const handleOpenDoor = (door: SystemDoor) => {
    void api.setSession(door.role);
    portfolio.navigateTo(door.route, door.role);
  };
  // explain:end system-map

  return (
    <div
      data-explain="system-map"
      className={`rounded-[24px] bg-[var(--raised)] alba-e1 ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <span className="font-display font-semibold text-[14px] text-[var(--ink)]">
          One shared store · four live doors
        </span>
        <span className="font-mono text-[12px] text-[var(--muted)] tabular-nums">
          {openOrderCount} active orders · {openTicketCount} tickets ·{' '}
          {new Date(state.now).toISOString().slice(11, 16)}
        </span>
      </div>

      {/* Inline SVG connection architecture diagram */}
      <div className="relative">
        <svg
          viewBox="0 0 720 88"
          role="img"
          aria-label="Diagram showing Cashier POS, Barista Display, Customer QR, and Manager Admin connected to one shared Alba Store and simulated clock"
          className="w-full h-[88px] hidden sm:block mb-2 text-[var(--ink)]"
        >
          {/* Connection paths between the 4 doors and central store */}
          <g fill="none" stroke="var(--line)" strokeWidth="2.5">
            <path d="M 100 84 C 165 56, 250 44, 360 44" />
            <path d="M 275 84 C 305 62, 330 52, 360 44" />
            <path d="M 445 84 C 415 62, 390 52, 360 44" />
            <path d="M 620 84 C 555 56, 470 44, 360 44" />
          </g>

          {/* Active surface highlight path */}
          <g fill="none" stroke="var(--brand)" strokeWidth="2.5" opacity="0.65">
            {latestOrigin === 'POS' && (
              <path d="M 100 84 C 165 56, 250 44, 360 44" />
            )}
            {latestOrigin === 'KDS' && (
              <path d="M 275 84 C 305 62, 330 52, 360 44" />
            )}
            {latestOrigin === 'CUSTOMER' && (
              <path d="M 445 84 C 415 62, 390 52, 360 44" />
            )}
            {latestOrigin === 'ADMIN' && (
              <path d="M 620 84 C 555 56, 470 44, 360 44" />
            )}
          </g>

          {/* Central Shared Truth Pill */}
          <rect
            x="236"
            y="6"
            width="248"
            height="48"
            rx="24"
            fill="var(--brand-soft)"
            stroke="var(--brand)"
            strokeWidth="1.5"
          />
          <text
            x="360"
            y="28"
            textAnchor="middle"
            fill="var(--brand)"
            fontSize="13"
            fontWeight="600"
            fontFamily="var(--font-display)"
          >
            Shared AlbaStore + Clock
          </text>
          <text
            x="360"
            y="43"
            textAnchor="middle"
            fill="var(--ink-2)"
            fontSize="11"
            fontFamily="var(--font-sans)"
          >
            Orders · Tickets · Pantry Stock · Shift
          </text>
        </svg>

        {/* Accessible, 44px+ touch-friendly interactive doors */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {SYSTEM_DOORS.map((door) => {
            const isRecent =
              (door.id === 'pos' && latestOrigin === 'POS') ||
              (door.id === 'kds' && latestOrigin === 'KDS') ||
              (door.id === 'guest' && latestOrigin === 'CUSTOMER') ||
              (door.id === 'admin' && latestOrigin === 'ADMIN');

            return (
              <button
                key={door.id}
                type="button"
                onClick={() => handleOpenDoor(door)}
                className={`min-h-[68px] p-3 rounded-[18px] text-left transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                  isRecent
                    ? 'bg-[var(--brand-soft)] shadow-[inset_0_0_0_1.5px_var(--brand)]'
                    : 'bg-[var(--surface)] hover:bg-[var(--surface-2)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 w-full">
                  <span className="font-display font-semibold text-[14px] text-[var(--ink)] leading-tight">
                    {door.label}
                  </span>
                  <span aria-hidden="true" className="text-[var(--brand)] text-[13px]">
                    →
                  </span>
                </div>
                <span className="text-[12px] text-[var(--muted)] leading-tight">
                  {door.roleLabel} · {door.accentNote}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
