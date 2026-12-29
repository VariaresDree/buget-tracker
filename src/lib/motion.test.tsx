import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import Amount from '../components/common/Amount';
import { sparkle } from './motion';

/** The device's setting; jsdom has none, which counts as wanting less motion. */
function allowMotion(allowed: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: allowed && query.includes('no-preference'),
  }));
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.querySelectorAll('.sparkles').forEach((el) => el.remove());
});
const shown = () => Number(screen.getByTestId('amount').textContent!.replace(/[₱,]/g, ''));
const at = (value: number | null) => (
  <span data-testid="amount">
    <Amount value={value} symbol="₱" />
  </span>
);

describe('a balance that changes', () => {
  test('counts to the new figure and stops exactly on it', () => {
    allowMotion(true);
    const { rerender } = render(at(100000));
    expect(shown()).toBe(1000);
    rerender(at(250075));
    expect(shown()).toBe(1000); // starts from the old one, no flash of the new
    act(() => void vi.advanceTimersByTime(200));
    expect(shown()).toBeGreaterThan(1000);
    expect(shown()).toBeLessThan(2500.75);
    act(() => void vi.advanceTimersByTime(1000));
    expect(shown()).toBe(2500.75);
  });

  test('changing again partway still ends on the latest figure', () => {
    allowMotion(true);
    const { rerender } = render(at(0));
    rerender(at(100000));
    act(() => void vi.advanceTimersByTime(200));
    rerender(at(5000));
    act(() => void vi.advanceTimersByTime(1000));
    expect(shown()).toBe(50);
  });

  test('is right at once when it first loads, and where motion is reduced', () => {
    allowMotion(true);
    const { rerender } = render(at(null));
    rerender(at(250000));
    expect(shown()).toBe(2500);
    allowMotion(false);
    rerender(at(900000));
    expect(shown()).toBe(9000);
  });
});

describe('sparkle', () => {
  test('adds a burst that screen readers skip, then cleans up after itself', () => {
    allowMotion(true);
    sparkle();
    const burst = document.querySelector('.sparkles')!;
    expect(burst).toHaveAttribute('aria-hidden', 'true');
    vi.advanceTimersByTime(2000);
    expect(document.querySelector('.sparkles')).toBeNull();
  });

  test('does nothing where motion is reduced', () => {
    allowMotion(false);
    sparkle();
    expect(document.querySelector('.sparkles')).toBeNull();
  });
});
