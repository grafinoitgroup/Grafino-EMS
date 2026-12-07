import type { Institution } from '../types';

export type SubscriptionHealthStatus =
  | 'active'
  | 'expiring_soon'
  | 'expired'
  | 'not_configured';

export interface CalendarDuration {
  years: number;
  months: number;
  days: number;
  totalDays: number;
}

export interface CampusSubscriptionMetrics {
  createdDate: Date | null;
  createdDateLabel: string;
  createdSource: 'recorded' | 'inferred' | 'unknown';
  provisioningMethod: string;
  createdBy: string;
  currency: string;
  monthlyPrice: number;
  planLabel: string;
  startDateIso: string | null;
  startDateLabel: string;
  expiresAtIso: string | null;
  expiresAtLabel: string;
  status: SubscriptionHealthStatus;
  daysElapsed: number;
  elapsedLabel: string;
  daysRemaining: number;
  remainingLabel: string;
  totalTermDays: number;
  progressPercent: number;
  lastExtendedLabel: string | null;
  lastExtendedBy: string | null;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MS_PER_DAY = 86_400_000;

/**
 * Formats a Date into local YYYY-MM-DD calendar date without UTC shift.
 */
export function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses either YYYY-MM-DD (as local midnight) or full ISO timestamp into a local-midnight Date.
 */
export function parseIsoCalendarDate(value?: string | null): Date | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const d = new Date(year, month - 1, day);
    if (
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day
    ) {
      return d;
    }
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/**
 * Resolves a campus's creation date from explicit `createdAt` or falls back to
 * the embedded Unix epoch millisecond timestamp in `inst-{13-digit-ts}-...` IDs.
 */
export function resolveCampusCreatedDate(
  inst: Pick<Institution, 'id' | 'createdAt'>
): { date: Date | null; source: 'recorded' | 'inferred' | 'unknown' } {
  if (inst.createdAt) {
    const parsed = new Date(inst.createdAt);
    if (!Number.isNaN(parsed.getTime())) {
      return { date: parsed, source: 'recorded' };
    }
  }
  const idMatch = /^inst-(\d{13})(?:-|$)/.exec(inst.id || '');
  if (idMatch) {
    const ts = Number(idMatch[1]);
    if (Number.isFinite(ts) && ts > 946_684_800_000) {
      const inferred = new Date(ts);
      if (!Number.isNaN(inferred.getTime())) {
        return { date: inferred, source: 'inferred' };
      }
    }
  }
  return { date: null, source: 'unknown' };
}

/**
 * Formats a Date or ISO date string as "Nov 28, 2026".
 */
export function formatCampusDate(value?: Date | string | null): string {
  if (!value) return 'Not set';
  const d = value instanceof Date ? value : parseIsoCalendarDate(value);
  if (!d || Number.isNaN(d.getTime())) return 'Not set';
  return `${MONTH_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/**
 * Adds whole calendar months to a YYYY-MM-DD date, clamping end-of-month safely
 * (e.g. Jan 31 + 1 month -> Feb 28/29 instead of overflowing into March).
 */
export function addMonthsToIsoDate(baseIsoDate: string, monthsToAdd: number): string {
  const base = parseIsoCalendarDate(baseIsoDate);
  if (!base) {
    const fallback = new Date();
    return addMonthsToIsoDate(toLocalIsoDate(fallback), monthsToAdd);
  }
  const wholeMonths = Math.trunc(monthsToAdd);
  const targetYear = base.getFullYear();
  const targetMonthIndex = base.getMonth() + wholeMonths;
  const origDay = base.getDate();

  // Compute last day of the target month
  const firstOfTarget = new Date(targetYear, targetMonthIndex, 1);
  const lastDayOfTargetMonth = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth() + 1,
    0
  ).getDate();

  const clampedDay = Math.min(origDay, lastDayOfTargetMonth);
  const result = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth(),
    clampedDay
  );
  return toLocalIsoDate(result);
}

/**
 * Computes exact calendar years, months, days, and total days between two local-midnight Dates.
 */
export function diffCalendarYMD(startDate: Date, endDate: Date): CalendarDuration {
  const s = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const e = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  const totalDays = Math.round((e.getTime() - s.getTime()) / MS_PER_DAY);

  if (totalDays <= 0) {
    return { years: 0, months: 0, days: 0, totalDays: Math.max(0, totalDays) };
  }

  let years = e.getFullYear() - s.getFullYear();
  let months = e.getMonth() - s.getMonth();
  let days = e.getDate() - s.getDate();

  if (days < 0) {
    const prevMonthLastDay = new Date(e.getFullYear(), e.getMonth(), 0).getDate();
    days += prevMonthLastDay;
    months -= 1;
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }

  return {
    years: Math.max(0, years),
    months: Math.max(0, months),
    days: Math.max(0, days),
    totalDays,
  };
}

/**
 * Formats a CalendarDuration into concise human text (e.g. "2 months, 14 days").
 */
export function formatCalendarDuration(diff: CalendarDuration): string {
  if (diff.totalDays <= 0) return '0 days';
  const parts: string[] = [];
  if (diff.years > 0) parts.push(`${diff.years} ${diff.years === 1 ? 'year' : 'years'}`);
  if (diff.months > 0) parts.push(`${diff.months} ${diff.months === 1 ? 'month' : 'months'}`);
  if (diff.days > 0 || parts.length === 0) {
    parts.push(`${diff.days} ${diff.days === 1 ? 'day' : 'days'}`);
  }
  return parts.join(', ');
}

/**
 * Computes full campus provisioning & subscription lifecycle metrics for the Inspect Details popup.
 */
export function computeCampusSubscriptionMetrics(
  inst: Institution,
  referenceDate: Date = new Date()
): CampusSubscriptionMetrics {
  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  const createdResolved = resolveCampusCreatedDate(inst);
  const createdCalendar = createdResolved.date
    ? new Date(
        createdResolved.date.getFullYear(),
        createdResolved.date.getMonth(),
        createdResolved.date.getDate()
      )
    : null;

  const startDate =
    parseIsoCalendarDate(inst.subscriptionStartDate) || createdCalendar;
  const expiresDate = parseIsoCalendarDate(inst.subscriptionExpiresAt);

  const startDateIso = startDate ? toLocalIsoDate(startDate) : null;
  const expiresAtIso = expiresDate ? toLocalIsoDate(expiresDate) : null;

  const monthlyPrice =
    typeof inst.subscriptionMonthlyPrice === 'number' &&
    Number.isFinite(inst.subscriptionMonthlyPrice) &&
    inst.subscriptionMonthlyPrice >= 0
      ? inst.subscriptionMonthlyPrice
      : 0;

  // Elapsed ("how long subscription has gone")
  let daysElapsed = 0;
  let elapsedLabel = 'Not started';
  if (startDate) {
    const rawElapsed = Math.round((today.getTime() - startDate.getTime()) / MS_PER_DAY);
    if (rawElapsed < 0) {
      daysElapsed = 0;
      const untilStart = Math.abs(rawElapsed);
      elapsedLabel = `Starts in ${untilStart} ${untilStart === 1 ? 'day' : 'days'}`;
    } else if (rawElapsed === 0) {
      daysElapsed = 0;
      elapsedLabel = 'Started today (0 days gone)';
    } else {
      daysElapsed = rawElapsed;
      const diff = diffCalendarYMD(startDate, today);
      elapsedLabel = `${formatCalendarDuration(diff)} gone`;
    }
  }

  // Remaining & Expiry Health
  let status: SubscriptionHealthStatus = 'not_configured';
  let daysRemaining = 0;
  let remainingLabel = 'No expiry date set';
  let totalTermDays = 0;
  let progressPercent = 0;

  if (expiresDate) {
    daysRemaining = Math.round((expiresDate.getTime() - today.getTime()) / MS_PER_DAY);

    if (daysRemaining < 0) {
      status = 'expired';
      const overdueDiff = diffCalendarYMD(expiresDate, today);
      remainingLabel = `Expired ${formatCalendarDuration(overdueDiff)} ago`;
    } else if (daysRemaining === 0) {
      status = 'expiring_soon';
      remainingLabel = 'Expires today';
    } else if (daysRemaining <= 15) {
      status = 'expiring_soon';
      const remDiff = diffCalendarYMD(today, expiresDate);
      remainingLabel = `${formatCalendarDuration(remDiff)} remaining`;
    } else {
      status = 'active';
      const remDiff = diffCalendarYMD(today, expiresDate);
      remainingLabel = `${formatCalendarDuration(remDiff)} remaining`;
    }

    if (startDate) {
      totalTermDays = Math.max(
        1,
        Math.round((expiresDate.getTime() - startDate.getTime()) / MS_PER_DAY)
      );
      if (daysRemaining < 0) {
        progressPercent = 100;
      } else {
        const clampedElapsed = Math.max(0, Math.min(totalTermDays, daysElapsed));
        progressPercent = Math.round((clampedElapsed / totalTermDays) * 100);
      }
    } else if (daysRemaining < 0) {
      progressPercent = 100;
    }
  }

  return {
    createdDate: createdResolved.date,
    createdDateLabel: createdResolved.date
      ? formatCampusDate(createdResolved.date)
      : 'Legacy / Pre-tracking',
    createdSource: createdResolved.source,
    provisioningMethod: inst.provisioningMethod?.trim() || 'Super Admin Portal',
    createdBy: inst.createdBy?.trim() || 'Super Admin',
    currency: inst.currency?.trim() || 'PKR',
    monthlyPrice,
    planLabel: inst.subscriptionPlan?.trim() || 'Monthly Plan',
    startDateIso,
    startDateLabel: startDate ? formatCampusDate(startDate) : 'Not set',
    expiresAtIso,
    expiresAtLabel: expiresDate ? formatCampusDate(expiresDate) : 'Not configured',
    status,
    daysElapsed,
    elapsedLabel,
    daysRemaining,
    remainingLabel,
    totalTermDays,
    progressPercent,
    lastExtendedLabel: inst.subscriptionLastExtendedAt
      ? formatCampusDate(inst.subscriptionLastExtendedAt)
      : null,
    lastExtendedBy: inst.subscriptionLastExtendedBy?.trim() || null,
  };
}

/**
 * Computes new start & expiry dates when extending a campus subscription by `monthsToAdd` months.
 * - If currently active (expiry >= today), adds months directly onto the current expiry date.
 * - If expired or unconfigured, starts the extended term cleanly from today.
 */
export function calculateExtendedSubscription(
  inst: Pick<Institution, 'id' | 'createdAt' | 'subscriptionStartDate' | 'subscriptionExpiresAt'>,
  monthsToAdd: number,
  referenceDate: Date = new Date()
): {
  subscriptionStartDate: string;
  subscriptionExpiresAt: string;
  previousExpiresAt: string | null;
  addedMonths: number;
  extendedFromToday: boolean;
} {
  const safeMonths = Math.max(1, Math.min(120, Math.trunc(monthsToAdd || 1)));
  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const todayIso = toLocalIsoDate(today);

  const existingExpiry = parseIsoCalendarDate(inst.subscriptionExpiresAt);
  const existingStart = parseIsoCalendarDate(inst.subscriptionStartDate);
  const created = resolveCampusCreatedDate(inst).date;

  const isCurrentlyActive = Boolean(
    existingExpiry && existingExpiry.getTime() >= today.getTime()
  );

  const baseIso = isCurrentlyActive && existingExpiry
    ? toLocalIsoDate(existingExpiry)
    : todayIso;

  const nextExpiresAt = addMonthsToIsoDate(baseIso, safeMonths);
  const nextStartDate = existingStart
    ? toLocalIsoDate(existingStart)
    : created && isCurrentlyActive
      ? toLocalIsoDate(created)
      : todayIso;

  return {
    subscriptionStartDate: nextStartDate,
    subscriptionExpiresAt: nextExpiresAt,
    previousExpiresAt: existingExpiry ? toLocalIsoDate(existingExpiry) : null,
    addedMonths: safeMonths,
    extendedFromToday: !isCurrentlyActive,
  };
}
