import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useSplitPaneContext } from '../portfolio/SplitPaneContext';

export interface NavSubItem {
  label: string;
  to: string;
  description?: string;
}

export interface NavItem {
  label: string;
  to: string;
  badgeCount?: number;
  subItems?: NavSubItem[];
}

export interface NavProps {
  brandTitle: string;
  items: NavItem[];
  primaryAction: React.ReactNode;
  maxItems?: number;
  hideNavLinksBelowLg?: boolean;
}

/**
 * Warm Hospitality Top Bar Navigation:
 * Zone 1: Single wordmark in the display face
 * Zone 2: Primary navigation items with soft filled pill + bold active state + optional grouped dropdown menu
 * Zone 3: 1 utility/session action
 */
export const Nav: React.FC<NavProps> = ({
  brandTitle,
  items,
  primaryAction,
  maxItems = 6,
  hideNavLinksBelowLg = false,
}) => {
  const location = useLocation();
  const { isInSplitPane } = useSplitPaneContext();
  const [openMenuIndex, setOpenMenuIndex] = useState<number | null>(null);
  const [menuAlignRight, setMenuAlignRight] = useState(true);
  const navRef = useRef<HTMLElement | null>(null);
  const triggerRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOpenMenuIndex(null);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (openMenuIndex === null) return;

    const trigger = triggerRefs.current[openMenuIndex];
    if (trigger) {
      const rect = trigger.getBoundingClientRect();
      // Align right if aligning left would push a 280px menu past the right viewport edge
      setMenuAlignRight(rect.left + 290 > window.innerWidth - 12);
    }

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        navRef.current &&
        !navRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpenMenuIndex(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const idx = openMenuIndex;
        setOpenMenuIndex(null);
        triggerRefs.current[idx]?.focus();
      }
    };
    const handleResize = () => {
      const tr = triggerRefs.current[openMenuIndex];
      if (tr) {
        const rect = tr.getBoundingClientRect();
        setMenuAlignRight(rect.left + 290 > window.innerWidth - 12);
      }
    };

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleResize);
    };
  }, [openMenuIndex]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const focusables = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []
    );
    if (focusables.length === 0) return;
    const idx = focusables.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusables[(idx + 1) % focusables.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusables[(idx - 1 + focusables.length) % focusables.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusables[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      focusables[focusables.length - 1].focus();
    }
  };

  return (
    <header
      className={`relative z-30 flex items-center justify-between gap-2.5 sm:gap-4 ${
        isInSplitPane ? 'px-3.5 py-2.5' : 'px-4 sm:px-7 py-3'
      } bg-[var(--surface)] border-b border-[var(--line)] shrink-0`}
    >
      {/* Zone 1: Single text wordmark */}
      <Link
        to="/demo"
        className={`font-display font-semibold ${
          isInSplitPane ? 'text-[16px]' : 'text-[18px] sm:text-[20px]'
        } text-[var(--ink)] whitespace-nowrap shrink-0 min-h-[40px] inline-flex items-center`}
      >
        {brandTitle}
      </Link>

      {/* Zone 2: Primary navigation links */}
      <nav
        ref={navRef}
        aria-label="Primary surface navigation"
        className={`${
          hideNavLinksBelowLg ? 'hidden lg:flex' : 'flex'
        } items-center gap-1 sm:gap-1.5 py-1 flex-wrap lg:flex-nowrap`}
      >
        {items.slice(0, maxItems).map((item, idx) => {
          if (item.subItems && item.subItems.length > 0) {
            const activeSub = item.subItems.find(
              (sub) =>
                location.pathname === sub.to ||
                location.pathname.startsWith(sub.to)
            );
            const isOpen = openMenuIndex === idx;
            const triggerLabel = activeSub
              ? `${item.label} · ${activeSub.label}`
              : item.label;

            return (
              <div key={item.label} className="relative shrink-0">
                <button
                  ref={(el) => {
                    triggerRefs.current[idx] = el;
                  }}
                  type="button"
                  aria-expanded={isOpen}
                  aria-haspopup="menu"
                  onClick={() => setOpenMenuIndex(isOpen ? null : idx)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setOpenMenuIndex(idx);
                      setTimeout(() => {
                        const first =
                          menuRef.current?.querySelector<HTMLElement>(
                            '[role="menuitem"]'
                          );
                        first?.focus();
                      }, 0);
                    }
                  }}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-[14px] sm:text-[15px] whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    activeSub || isOpen
                      ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                      : 'text-[var(--ink-2)] font-medium hover:bg-[var(--surface-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{triggerLabel}</span>
                  <span aria-hidden="true" className="text-[12px]">
                    {isOpen ? '▴' : '▾'}
                  </span>
                </button>

                {isOpen && (
                  <div
                    ref={menuRef}
                    role="menu"
                    aria-label={`${item.label} navigation`}
                    onKeyDown={handleMenuKeyDown}
                    className={`absolute top-full mt-2 w-[272px] max-w-[calc(100vw-16px)] rounded-[20px] bg-[var(--raised)] p-2 alba-e3 z-50 border border-[var(--line)] space-y-1 ${
                      menuAlignRight ? 'right-0' : 'left-0'
                    }`}
                  >
                    {item.subItems.map((sub) => {
                      const isSubActive =
                        location.pathname === sub.to ||
                        location.pathname.startsWith(sub.to);
                      return (
                        <Link
                          key={sub.to}
                          role="menuitem"
                          to={sub.to}
                          aria-current={isSubActive ? 'page' : undefined}
                          onClick={() => setOpenMenuIndex(null)}
                          className={`block min-h-[52px] px-3.5 py-2.5 rounded-[14px] transition-colors ${
                            isSubActive
                              ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                              : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[14px]">
                            <span
                              className={
                                isSubActive ? 'font-semibold' : 'font-medium'
                              }
                            >
                              {sub.label}
                            </span>
                            {isSubActive && (
                              <span className="text-[12px] font-semibold">
                                Active
                              </span>
                            )}
                          </div>
                          {sub.description && (
                            <p
                              className={`text-[12.5px] leading-snug mt-0.5 ${
                                isSubActive
                                  ? 'text-[var(--ink-2)] font-normal'
                                  : 'text-[var(--muted)] font-normal'
                              }`}
                            >
                              {sub.description}
                            </p>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          const isActive =
            location.pathname === item.to ||
            (item.to !== '/pos' &&
              item.to !== '/kds' &&
              !item.to.includes('?') &&
              location.pathname.startsWith(item.to));

          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[40px] ${
                isInSplitPane
                  ? 'px-2.5 py-1 text-[13px]'
                  : 'px-3.5 py-1.5 text-[14px] sm:text-[15px]'
              } rounded-full whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                isActive
                  ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                  : 'text-[var(--ink-2)] font-medium hover:bg-[var(--surface-2)] hover:text-[var(--ink)]'
              }`}
            >
              <span>{item.label}</span>
              {item.badgeCount !== undefined && item.badgeCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] text-[12px] font-semibold tabular-nums">
                  {item.badgeCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Zone 3: 1 Utility Action */}
      <div className="flex items-center shrink-0">{primaryAction}</div>
    </header>
  );
};
