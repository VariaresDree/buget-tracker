import { useCountUp } from '../../hooks/useCountUp';
import { formatMoney } from '../../lib/money';

interface Props {
  /** Minor units; null while it is still being worked out. */
  value: number | null;
  symbol: string;
}

/** Money that may not be known yet: a placeholder until it is. A change counts up or down. */
export default function Amount({ value, symbol }: Props) {
  const shown = useCountUp(value);
  if (shown !== null) return formatMoney(shown, symbol);
  return <span className="amount-loading" role="img" aria-label="Loading" />;
}
