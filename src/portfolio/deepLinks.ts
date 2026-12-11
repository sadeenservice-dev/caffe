import { SessionRole } from '../domain/types';
import { EXPLANATIONS } from '../explain/explanations';

export type PortfolioTourId = 'quick' | 'full' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export interface ParsedDeepLinks {
  role: SessionRole | null;
  tourId: PortfolioTourId | null;
  explainId: string | null;
  warnings: string[];
}

const VALID_ROLES: Record<string, SessionRole> = {
  cashier: 'CASHIER',
  barista: 'BARISTA',
  guest: 'GUEST',
  manager: 'MANAGER',
};

const VALID_TOURS: Record<string, PortfolioTourId> = {
  quick: 'quick',
  full: 'full',
  a: 'A',
  b: 'B',
  c: 'C',
  d: 'D',
  e: 'E',
  f: 'F',
};

const KNOWN_PARAMS = new Set([
  'role',
  'tour',
  'explain',
  'display',
  'view',
  'from',
  'split',
  'tab',
  'product',
]);

/**
 * Parses deep-link query params from either React Router's hash search (`#/pos?explain=...`)
 * or top-level window.location.search (`?tour=quick#/pos`).
 * Gracefully degrades unknown IDs or params into quiet warning messages instead of throwing.
 */
export function parsePortfolioDeepLinks(
  hashSearch: string,
  windowSearch = ''
): ParsedDeepLinks {
  const warnings: string[] = [];
  const merged = new URLSearchParams(windowSearch);
  const fromHash = new URLSearchParams(hashSearch);
  fromHash.forEach((value, key) => {
    merged.set(key, value);
  });

  let role: SessionRole | null = null;
  const rawRole = merged.get('role');
  if (rawRole !== null) {
    const mapped = VALID_ROLES[rawRole.trim().toLowerCase()];
    if (mapped) {
      role = mapped;
    } else if (rawRole.trim()) {
      warnings.push(`Unknown role "${rawRole}" was ignored.`);
    }
  }

  let tourId: PortfolioTourId | null = null;
  const rawTour = merged.get('tour');
  if (rawTour !== null) {
    const mapped = VALID_TOURS[rawTour.trim().toLowerCase()];
    if (mapped) {
      tourId = mapped;
    } else if (rawTour.trim()) {
      warnings.push(`Tour "${rawTour}" was not found.`);
    }
  }

  let explainId: string | null = null;
  const rawExplain = merged.get('explain');
  if (rawExplain !== null) {
    const trimmed = rawExplain.trim();
    if (EXPLANATIONS[trimmed]) {
      explainId = trimmed;
    } else if (trimmed) {
      warnings.push(
        "That explanation wasn't found — showing this screen cleanly."
      );
    }
  }

  merged.forEach((_, key) => {
    if (!KNOWN_PARAMS.has(key.toLowerCase())) {
      warnings.push(`Unknown parameter "${key}" was ignored cleanly.`);
    }
  });

  return {
    role,
    tourId,
    explainId,
    warnings,
  };
}

export function buildShareableViewUrl(opts: {
  origin: string;
  pathname: string;
  routePath: string;
  role: SessionRole;
  explainId?: string | null;
  tourId?: PortfolioTourId | null;
}): string {
  const params = new URLSearchParams();
  params.set('role', opts.role.toLowerCase());
  if (opts.explainId) {
    params.set('explain', opts.explainId);
  }
  if (opts.tourId) {
    params.set('tour', opts.tourId);
  }
  const cleanRoute = opts.routePath.startsWith('/')
    ? opts.routePath
    : `/${opts.routePath}`;
  const query = params.toString();
  return `${opts.origin}${opts.pathname}#${cleanRoute}${query ? `?${query}` : ''}`;
}
