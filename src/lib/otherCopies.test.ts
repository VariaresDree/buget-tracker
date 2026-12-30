import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { answerServiceWorker, freeStorage } from './otherCopies';

/** The service worker's side, as it runs there, with stand-ins for the open copies. */
function serviceWorker(copies: object[]) {
  const listeners: Record<string, (event: object) => void> = {};
  const self = {
    clients: { matchAll: async () => copies },
    addEventListener: (type: string, listener: (event: object) => void) => {
      listeners[type] = listener;
    },
  };
  new Function('self', readFileSync('public/release-storage.js', 'utf8'))(self);
  return async (from: string, data: unknown) => {
    const work: Promise<unknown>[] = [];
    listeners.message({ data, source: { id: from }, waitUntil: (p: Promise<unknown>) => work.push(p) });
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all(work);
    return work.length;
  };
}

function copy(id: string, state: 'visible' | 'hidden', alive: boolean) {
  return {
    id,
    url: `https://app.test/?${id}`,
    visibilityState: state,
    navigate: vi.fn(async () => null),
    postMessage: (_message: unknown, [port]: MessagePort[]) => {
      if (alive) port.postMessage('here');
    },
  };
}

describe('the service worker, asked to free the storage', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout'] }));
  afterEach(() => void vi.useRealTimers());

  test('reloads only copies out of sight that no longer answer', async () => {
    const [asking, frozen] = [copy('asking', 'visible', true), copy('frozen', 'hidden', false)];
    const [working, onScreen] = [copy('working', 'hidden', true), copy('screen', 'visible', false)];
    const tell = serviceWorker([asking, frozen, working, onScreen]);
    await tell('asking', { type: 'free-storage' });
    expect(frozen.navigate).toHaveBeenCalledExactlyOnceWith(frozen.url);
    for (const other of [asking, working, onScreen]) expect(other.navigate).not.toHaveBeenCalled();
  });

  test('never reloads the copy that asked, even if it is out of sight by then', async () => {
    const asking = copy('asking', 'hidden', false);
    await serviceWorker([asking])('asking', { type: 'free-storage' });
    expect(asking.navigate).not.toHaveBeenCalled();
  });

  test('one that cannot be reloaded does not stop the others, and other messages do nothing', async () => {
    const [stubborn, frozen] = [copy('a', 'hidden', false), copy('b', 'hidden', false)];
    stubborn.navigate.mockRejectedValue(new TypeError());
    const tell = serviceWorker([stubborn, frozen]);
    expect(await tell('asking', undefined)).toBe(0);
    await tell('asking', { type: 'free-storage' });
    expect(frozen.navigate).toHaveBeenCalledOnce();
  });
});

describe('the app', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('answers when asked whether it is still running', () => {
    const container = new EventTarget();
    vi.stubGlobal('navigator', { serviceWorker: container });
    answerServiceWorker();
    const port = { postMessage: vi.fn() };
    const ask = (data: unknown) =>
      container.dispatchEvent(Object.assign(new Event('message'), { data, ports: [port] }));
    ask('something else');
    expect(port.postMessage).not.toHaveBeenCalled();
    ask({ type: 'are-you-there' });
    expect(port.postMessage).toHaveBeenCalledOnce();
  });

  test('asks the service worker to free the storage, where there is one', async () => {
    const active = { postMessage: vi.fn() };
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active }) } });
    await freeStorage();
    expect(active.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'free-storage' });
    vi.stubGlobal('navigator', {});
    await freeStorage(); // private windows and tests have none
    answerServiceWorker();
  });
});
