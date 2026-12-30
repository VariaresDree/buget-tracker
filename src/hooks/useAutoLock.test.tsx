import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import { useAutoLock } from './useAutoLock';

const initialState = useAppStore.getState();
const START = new Date('2026-12-30T09:00').getTime();

/** A sleeping phone: the clock moves on, but no timer runs. */
const sleepUntil = (minutes: number) => vi.setSystemTime(START + minutes * 60_000);
const status = () => useAppStore.getState().lockStatus;
const comeBack = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  useAppStore.setState(
    { ...initialState, lockStatus: 'unlocked', settings: { ...initialState.settings, autoLockMinutes: 5 } },
    true,
  );
  renderHook(() => useAutoLock());
});
afterEach(() => {
  vi.useRealTimers();
});

test('locks on coming back after longer than the limit, though its timer slept too', () => {
  sleepUntil(6);
  comeBack();
  expect(status()).toBe('locked');
});

test('the first tap after that long locks, instead of starting the wait again', () => {
  sleepUntil(6);
  act(() => void fireEvent.pointerDown(window));
  expect(status()).toBe('locked');
});

test('coming back sooner leaves it open, counted from the last thing done', () => {
  sleepUntil(4);
  act(() => void fireEvent.keyDown(window));
  sleepUntil(8);
  comeBack();
  expect(status()).toBe('unlocked');
  sleepUntil(9);
  comeBack();
  expect(status()).toBe('locked');
});
