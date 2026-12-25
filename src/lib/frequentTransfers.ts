export interface Route {
  fromId: number;
  toId: number;
}

interface Side {
  accountId: number;
  amount: number;
  transferGroupId: string | null;
}

/** The routes money is moved along most, among the accounts there are. */
export function frequentTransfers(
  transactions: Side[],
  accounts: { id: number }[],
  max = 6,
): Route[] {
  const transfers = new Map<string, Partial<Route>>();
  for (const { transferGroupId, amount, accountId } of transactions) {
    if (transferGroupId === null) continue;
    const route = transfers.get(transferGroupId) ?? {};
    transfers.set(transferGroupId, { ...route, [amount < 0 ? 'fromId' : 'toId']: accountId });
  }

  const known = new Set<number | undefined>(accounts.map((a) => a.id));
  const uses = new Map<string, { route: Route; count: number }>();
  for (const { fromId, toId } of transfers.values()) {
    if (!known.has(fromId) || !known.has(toId)) continue;
    const route = { fromId: fromId!, toId: toId! };
    const key = `${fromId} ${toId}`;
    uses.set(key, { route, count: (uses.get(key)?.count ?? 0) + 1 });
  }
  return [...uses.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, max)
    .map(({ route }) => route);
}
