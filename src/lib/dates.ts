// Dates are local-timezone YYYY-MM-DD strings; months are YYYY-MM.

export function todayISO(): string {
  return toISO(new Date());
}

function toISO(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

export function monthOf(dateISO: string): string {
  return dateISO.slice(0, 7);
}

export function daysInMonth(month: string): number {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m, 0).getDate();
}

export function addMonths(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number);
  const total = year * 12 + (m - 1) + delta;
  const newYear = Math.floor(total / 12);
  const newMonth = (total % 12) + 1;
  return `${newYear}-${String(newMonth).padStart(2, '0')}`;
}

export function addDays(dateISO: string, delta: number): string {
  const d = new Date(`${dateISO}T00:00`);
  d.setDate(d.getDate() + delta);
  return toISO(d);
}

/** The seven days, Monday first, of the week holding `dateISO`. */
export function weekDates(dateISO: string): string[] {
  const sinceMonday = (new Date(`${dateISO}T00:00`).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(dateISO, i - sinceMonday));
}

export function monthDates(month: string): string[] {
  return Array.from(
    { length: daysInMonth(month) },
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
  );
}

// Built once: making a formatter is slow, and long lists format many dates. Dates
// are read and printed as UTC, so the device changing time zone can't shift a day.
const dateFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' });
const monthFormat = dateFormat({ month: 'long', year: 'numeric' });
const dayFormat = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' });
const dayYearFormat = dateFormat({
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
});

/** "November 2026" for a YYYY-MM month, in the device's language. */
export function formatMonth(month: string): string {
  return monthFormat.format(new Date(`${month}-01T00:00Z`));
}

const HALF_A_YEAR = 183 * 86_400_000;

/** "Today", "Yesterday", "Tomorrow", or "Fri, 14 Nov", with the year where that could be mistaken. */
export function formatDay(dateISO: string, today: string = todayISO()): string {
  if (dateISO === today) return 'Today';
  if (dateISO === addDays(today, -1)) return 'Yesterday';
  if (dateISO === addDays(today, 1)) return 'Tomorrow';
  const date = Date.parse(`${dateISO}T00:00Z`);
  // No date at all: better shown as it is than an error that takes the screen with it.
  if (Number.isNaN(date)) return dateISO;
  const clear =
    dateISO.slice(0, 4) === today.slice(0, 4) ||
    Math.abs(date - Date.parse(`${today}T00:00Z`)) < HALF_A_YEAR;
  return (clear ? dayFormat : dayYearFormat).format(date);
}
