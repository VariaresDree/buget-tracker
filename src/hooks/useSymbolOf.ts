import { useCallback } from 'react';
import { currencySymbol, isForeign } from '../lib/currency';
import { useAppStore } from '../store/useAppStore';

/** The symbol for an account's money, by its id. */
export function useSymbolOf(): (accountId: number | null) => string {
  const accounts = useAppStore((s) => s.accounts);
  const main = useAppStore((s) => s.settings.currencyCode);
  const mainSymbol = useAppStore((s) => s.settings.currencySymbol);
  return useCallback(
    (accountId) => {
      const account = accounts?.find((a) => a.id === accountId);
      return account && isForeign(account, main) ? currencySymbol(account.currency!) : mainSymbol;
    },
    [accounts, main, mainSymbol],
  );
}
