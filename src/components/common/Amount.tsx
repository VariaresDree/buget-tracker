import { formatMoney } from '../../lib/money';

interface Props {
  /** Minor units; null while it is still being worked out. */
  value: number | null;
  symbol: string;
}

/** Money that may not be known yet: a placeholder, never a wrong figure. */
export default function Amount({ value, symbol }: Props) {
  if (value !== null) return formatMoney(value, symbol);
  return <span className="amount-loading" role="img" aria-label="Loading" />;
}
