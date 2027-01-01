// Days of the access service and its console are days in India. Times are stored as moments; only the borders of days are here.

const OFFSET_MS = 5.5 * 3_600_000;

/** "2027-01-31" for a moment. India has no daylight saving. */
export const indiaDay = (moment: number | string): string => new Date(new Date(moment).getTime() + OFFSET_MS).toISOString().slice(0, 10);

/** "2027-01-31 14:05:00" in India, as a spreadsheet reads it. */
export const indiaSheetTime = (iso: string): string => new Date(Date.parse(iso) + OFFSET_MS).toISOString().slice(0, 19).replace("T", " ");

/** The moment at which a day starts in India. */
export const indiaDayStart = (day: string): number => Date.parse(`${day}T00:00:00Z`) - OFFSET_MS;

/** A day some days later, or earlier. */
export const addDays = (day: string, count: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);

/** The Monday of the week of a day. */
export const mondayOf = (day: string): string => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
