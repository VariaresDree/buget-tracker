let last = 0;

/**
 * An id for a new row. Devices add rows while they are apart, so counting 1, 2, 3
 * would give two of them the same one. Based on the time, so ids still sort in the
 * order rows were added; the random part keeps two devices from meeting.
 */
export function newId(): number {
  last = Math.max(last + 1, Date.now() * 1024 + Math.floor(Math.random() * 1024));
  return last;
}
