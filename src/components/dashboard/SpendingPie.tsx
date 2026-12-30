import { lazy, Suspense } from 'react';
import type { PieSlice } from '../../lib/charts';
import ErrorBoundary from '../common/ErrorBoundary';

// The chart library is over a third of the app's code. AppShell fetches it early.
const CategoryPie = lazy(() => import('./CategoryPie'));

export default function SpendingPie({ slices, symbol }: { slices: PieSlice[]; symbol: string }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<div className="chart-box chart-loading" />}>
        <CategoryPie slices={slices} symbol={symbol} />
      </Suspense>
    </ErrorBoundary>
  );
}
