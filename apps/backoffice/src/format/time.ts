/**
 * Instants as the staff reads them. The API gives UTC milliseconds (BACKOFFICE.md §7.3); a screen
 * writes them in a time zone it names: the accounting time zone of the operator shown, or
 * `Africa/Abidjan` (UTC+0, the first operator) when the scope is the whole platform.
 */
export const DEFAULT_TIME_ZONE = 'Africa/Abidjan';

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let found = formatters.get(timeZone);
  if (found === undefined) {
    found = new Intl.DateTimeFormat('fr-FR', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, found);
  }
  return found;
}

/** "05/12/2026 10:00" in `timeZone`. */
export function formatDateTime(ms: number, timeZone: string = DEFAULT_TIME_ZONE): string {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  return `${parts['day']}/${parts['month']}/${parts['year']} ${parts['hour']}:${parts['minute']}`;
}

/** A duration in minutes, rounded down: 1 800 000 ms -> "30 min". */
export function formatMinutes(ms: number): string {
  return `${Math.max(0, Math.floor(ms / 60_000))}\u00A0min`;
}
