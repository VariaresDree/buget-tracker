// Accounts can be in different currencies. Nothing is converted: that would need
// exchange rates from a server, and this app sends nothing out.
// shortcut: every currency has two decimals here; yen and won show ".00" until
// money.ts knows better.

interface AccountLike {
  id: number;
  currency: string | null; // null = the main one, from Settings
}

const symbols = new Map<string, string>();

/** "$", "€", "A$"; a code with no symbol stands apart from the number. */
export function currencySymbol(code: string): string {
  let symbol = symbols.get(code);
  if (symbol === undefined) {
    const parts = new Intl.NumberFormat('en', { style: 'currency', currency: code }).formatToParts(0);
    symbol = parts.find((part) => part.type === 'currency')!.value;
    if (/[a-z]$/i.test(symbol)) symbol += '\u00a0';
    symbols.set(code, symbol);
  }
  return symbol;
}

/** Every currency the device knows, as [code, "USD · US Dollar"], the main one first. */
export function currencyOptions(main: string): [string, string][] {
  const names = new Intl.DisplayNames(undefined, { type: 'currency' });
  const others = Intl.supportedValuesOf('currency').filter((code) => code !== main);
  return [[main, `${main} (main)`], ...others.map((c): [string, string] => [c, `${c} · ${names.of(c)}`])];
}

export function isForeign(account: AccountLike, main: string): boolean {
  return account.currency !== null && account.currency !== main;
}

/** Only what can be added up in the main currency. */
export function mainSpending<T extends { accountId: number }>(
  rows: T[],
  accounts: AccountLike[],
  main: string,
): T[] {
  const foreign = new Set(accounts.filter((a) => isForeign(a, main)).map((a) => a.id));
  return foreign.size === 0 ? rows : rows.filter((row) => !foreign.has(row.accountId));
}
