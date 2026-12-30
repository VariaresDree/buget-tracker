import { afterEach, describe, expect, test, vi } from 'vitest';
import { answerServiceWorker, freeStorage } from './otherCopies';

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
