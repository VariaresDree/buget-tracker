// Transaction search. Runs over the already-decrypted list in memory; the
// query is never stored or sent anywhere.

import { formatMoney } from './money';

interface Searchable {
  amount: number; // minor units, negative for spending
  note: string;
}

/**
 * True when every word of `query` appears in the transaction's note, category,
 * account or amount (case-insensitive), the amount with or without its commas. An
 * empty query matches everything.
 */
export function matchesQuery(
  tx: Searchable,
  query: string,
  accountName: string,
  categoryName: string,
): boolean {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.replace(/^[^\p{L}\p{N}]+/u, '')) // "₱500" and "-500" look for 500
    .filter(Boolean);
  if (terms.length === 0) return true;
  const amount = Math.abs(tx.amount);
  const haystack = [
    tx.note, categoryName, accountName, (amount / 100).toFixed(2), formatMoney(amount, ''),
  ]
    .join(' ')
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}
