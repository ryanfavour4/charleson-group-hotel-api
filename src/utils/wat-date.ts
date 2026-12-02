/**
 * Reporting date utilities anchored strictly to Nigeria time (Africa/Lagos, UTC+1).
 * Nigeria does not observe Daylight Saving Time, so the offset is fixed at +01:00.
 */

export const WAT_TIMEZONE = "Africa/Lagos";
export const WAT_UTC_OFFSET = "+01:00";
const WAT_OFFSET_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export type ReportingPeriodType = "daily" | "weekly" | "monthly" | "custom";

export interface WatDateRange {
    period: ReportingPeriodType;
    timezone: typeof WAT_TIMEZONE;
    utcOffset: typeof WAT_UTC_OFFSET;
    /** Inclusive start calendar date in WAT (YYYY-MM-DD) */
    startDate: string;
    /** Inclusive end calendar date in WAT (YYYY-MM-DD) */
    endDate: string;
    /** Inclusive UTC boundary timestamp for MongoDB $gte queries */
    startUtc: Date;
    /** Exclusive UTC boundary timestamp for MongoDB $lt queries */
    endUtc: Date;
}

export class InvalidDateRangeError extends Error {
    status = 400;
    constructor(message: string) {
        super(message);
        this.name = "InvalidDateRangeError";
    }
}

/**
 * Formats a UTC Date as YYYY-MM-DD in Africa/Lagos (UTC+1).
 */
export function utcToWatYmd(date: Date = new Date()): string {
    const shifted = new Date(date.getTime() + WAT_OFFSET_MS);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
    const d = String(shifted.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

/**
 * Parses and strictly validates a YYYY-MM-DD calendar date string.
 */
export function parseWatYmd(value: string): { year: number; month: number; day: number } {
    const trimmed = String(value || "").trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) {
        throw new InvalidDateRangeError(
            `Invalid date "${value}". Expected YYYY-MM-DD format.`
        );
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    const probe = new Date(Date.UTC(year, month - 1, day));
    if (
        probe.getUTCFullYear() !== year ||
        probe.getUTCMonth() + 1 !== month ||
        probe.getUTCDate() !== day
    ) {
        throw new InvalidDateRangeError(`Invalid calendar date "${value}".`);
    }

    return { year, month, day };
}

/**
 * Parses and strictly validates a YYYY-MM (or YYYY-MM-DD) month string.
 */
export function parseWatMonth(value: string): { year: number; month: number } {
    const trimmed = String(value || "").trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
    if (!match) {
        throw new InvalidDateRangeError(
            `Invalid month "${value}". Expected YYYY-MM format.`
        );
    }

    const year = Number(match[1]);
    const month = Number(match[2]);

    if (month < 1 || month > 12) {
        throw new InvalidDateRangeError(`Invalid month "${value}".`);
    }

    if (match[3]) {
        parseWatYmd(trimmed);
    }

    return { year, month };
}

/**
 * Converts midnight (00:00:00.000) of a WAT calendar date into the exact UTC Date.
 */
export function watMidnightToUtc(year: number, month: number, day: number): Date {
    return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - WAT_OFFSET_MS);
}

/**
 * End-of-day range: exact midnight-to-midnight in WAT (UTC+1).
 */
export function getWatDayRange(dateYmd?: string): WatDateRange {
    const targetYmd = dateYmd ? dateYmd.trim() : utcToWatYmd();
    const { year, month, day } = parseWatYmd(targetYmd);

    const startUtc = watMidnightToUtc(year, month, day);
    const endUtc = new Date(startUtc.getTime() + ONE_DAY_MS);

    return {
        period: "daily",
        timezone: WAT_TIMEZONE,
        utcOffset: WAT_UTC_OFFSET,
        startDate: targetYmd,
        endDate: targetYmd,
        startUtc,
        endUtc,
    };
}

/**
 * Weekly range: Monday 00:00:00.000 WAT through Sunday 23:59:59.999 WAT
 * (represented as [Monday 00:00 WAT, next Monday 00:00 WAT) in UTC).
 */
export function getWatWeekRange(anchorDateYmd?: string): WatDateRange {
    const targetYmd = anchorDateYmd ? anchorDateYmd.trim() : utcToWatYmd();
    const { year, month, day } = parseWatYmd(targetYmd);

    const anchorStartUtc = watMidnightToUtc(year, month, day);
    // Shift back to WAT wall-clock UTC view to inspect weekday (0 = Sun, 1 = Mon, ..., 6 = Sat)
    const watDayOfWeek = new Date(anchorStartUtc.getTime() + WAT_OFFSET_MS).getUTCDay();
    const daysSinceMonday = (watDayOfWeek + 6) % 7;

    const startUtc = new Date(anchorStartUtc.getTime() - daysSinceMonday * ONE_DAY_MS);
    const endUtc = new Date(startUtc.getTime() + 7 * ONE_DAY_MS);
    const sundayUtc = new Date(endUtc.getTime() - ONE_DAY_MS);

    return {
        period: "weekly",
        timezone: WAT_TIMEZONE,
        utcOffset: WAT_UTC_OFFSET,
        startDate: utcToWatYmd(startUtc),
        endDate: utcToWatYmd(sundayUtc),
        startUtc,
        endUtc,
    };
}

/**
 * Monthly range: calendar month 1st 00:00:00.000 WAT through next month's 1st 00:00:00.000 WAT (exclusive).
 */
export function getWatMonthRange(monthOrDate?: string): WatDateRange {
    const target = monthOrDate ? monthOrDate.trim() : utcToWatYmd().slice(0, 7);
    const { year, month } = parseWatMonth(target);

    const startUtc = watMidnightToUtc(year, month, 1);
    const nextYear = month === 12 ? year + 1 : year;
    const nextMonth = month === 12 ? 1 : month + 1;
    const endUtc = watMidnightToUtc(nextYear, nextMonth, 1);
    const lastDayUtc = new Date(endUtc.getTime() - ONE_DAY_MS);

    return {
        period: "monthly",
        timezone: WAT_TIMEZONE,
        utcOffset: WAT_UTC_OFFSET,
        startDate: utcToWatYmd(startUtc),
        endDate: utcToWatYmd(lastDayUtc),
        startUtc,
        endUtc,
    };
}

/**
 * Custom date range: inclusive startDate through inclusive endDate in WAT.
 */
export function getWatCustomRange(startDateYmd: string, endDateYmd: string): WatDateRange {
    const startParts = parseWatYmd(startDateYmd);
    const endParts = parseWatYmd(endDateYmd);

    const startUtc = watMidnightToUtc(startParts.year, startParts.month, startParts.day);
    const endDayStartUtc = watMidnightToUtc(endParts.year, endParts.month, endParts.day);

    if (startUtc > endDayStartUtc) {
        throw new InvalidDateRangeError(
            "startDate must be earlier than or equal to endDate."
        );
    }

    const endUtc = new Date(endDayStartUtc.getTime() + ONE_DAY_MS);

    return {
        period: "custom",
        timezone: WAT_TIMEZONE,
        utcOffset: WAT_UTC_OFFSET,
        startDate: utcToWatYmd(startUtc),
        endDate: utcToWatYmd(endDayStartUtc),
        startUtc,
        endUtc,
    };
}

/**
 * Resolves query parameters into a WAT reporting range, or null when period === "all".
 */
export function resolveWatReportingRange(params: {
    period?: string;
    date?: string;
    month?: string;
    startDate?: string;
    endDate?: string;
}): WatDateRange | null {
    const rawPeriod = params.period?.trim().toLowerCase();

    if (rawPeriod === "all") {
        return null;
    }

    if (params.startDate || params.endDate) {
        if (!params.startDate || !params.endDate) {
            throw new InvalidDateRangeError(
                "Both startDate and endDate are required when filtering by a custom date range."
            );
        }
        return getWatCustomRange(params.startDate, params.endDate);
    }

    if (!rawPeriod) {
        if (params.month) return getWatMonthRange(params.month);
        if (params.date) return getWatDayRange(params.date);
        return getWatDayRange();
    }

    switch (rawPeriod) {
        case "daily":
        case "eod":
            return getWatDayRange(params.date);
        case "weekly":
            return getWatWeekRange(params.date);
        case "monthly":
            return getWatMonthRange(params.month || params.date);
        case "custom":
            throw new InvalidDateRangeError(
                "Both startDate and endDate are required for custom reporting period."
            );
        default:
            throw new InvalidDateRangeError(
                `Invalid period "${params.period}". Expected one of: daily, weekly, monthly, custom, all.`
            );
    }
}
