import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const SCOPE = 'https://app.test/budget/';
type Listener = (event: object) => void;
type Files = { url: string; revision: string | null }[];

/** Stand-in for the browser's cache storage: named caches of responses by address. */
function cacheStorage() {
  const stores = new Map<string, Map<string, Response>>();
  const address = (key: string | Request) => (typeof key === 'string' ? key : key.url);
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      put: async (key: string, response: Response) => void store.set(key, response),
      match: async (key: string | Request) => store.get(address(key))?.clone(),
    };
  };
  const match = async (key: string) =>
    [...stores.values()].map((store) => store.get(key)).find(Boolean)?.clone();
  return { stores, open, match, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name) };
}

/** Runs the real file as a browser would, with stand-ins for what surrounds it. */
function start({
  files = [{ url: 'index.html', revision: 'r1' }, { url: 'assets/app-1.js', revision: null }] as Files,
  caches = cacheStorage(),
  copies = [] as object[],
} = {}) {
  const listeners: Record<string, Listener> = {};
  const fetched = vi.fn(async (input: string | { url: string }) => {
    const url = typeof input === 'string' ? input : input.url;
    return url.includes('missing') ? new Response('', { status: 404 }) : new Response(`net ${url}`);
  });
  const self = {
    __WB_MANIFEST: files,
    registration: { scope: SCOPE },
    clients: { matchAll: async () => copies, claim: vi.fn(async () => {}) },
    skipWaiting: vi.fn(async () => {}),
    addEventListener: (type: string, listener: Listener) => (listeners[type] = listener),
  };
  class URLPattern {
    constructor(public pattern: object) {}
  }
  new Function('self', 'caches', 'fetch', 'URLPattern', readFileSync('src/sw.js', 'utf8'))(
    self, caches, fetched, URLPattern,
  );
  /** Sends it an event and waits for all the work that event is kept alive for. */
  const send = async (type: string, event: object = {}) => {
    const work: Promise<unknown>[] = [];
    listeners[type]({ waitUntil: (p: Promise<unknown>) => work.push(p), ...event });
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(3000);
    await Promise.all(work);
    return work.length;
  };
  const answer = async (url: string, more: object = {}) => {
    let response: Promise<Response> | undefined;
    const request = { url, method: 'GET', mode: 'cors', ...more };
    listeners.fetch({ request, respondWith: (r: Promise<Response>) => (response = r) });
    return response && (await response).text();
  };
  return { self, caches, fetched, send, answer };
}

describe('installing', () => {
  test('tells the browser to answer from the cache by itself, and leave the rest alone', async () => {
    const addRoutes = vi.fn(async (_routes: unknown[]) => {});
    const { send, caches, self } = start();
    await send('install', { addRoutes });
    const [name] = await caches.keys();
    expect(addRoutes).toHaveBeenCalledExactlyOnceWith([
      {
        condition: { urlPattern: { pattern: { pathname: '/budget/*', baseURL: SCOPE } }, requestMethod: 'GET' },
        source: { cacheName: name },
      },
      { condition: { urlPattern: { pattern: {} } }, source: 'network' },
    ]);
    expect(self.skipWaiting).toHaveBeenCalledOnce();
  });

  test('keeps every file, and the page under the address the app opens with', async () => {
    const { send, caches } = start();
    await send('install');
    const [store] = caches.stores.values();
    expect([...store.keys()].sort()).toEqual([
      SCOPE, `${SCOPE}assets/app-1.js`, `${SCOPE}index.html`,
    ]);
  });

  test('a browser that refuses the routes still gets a working app', async () => {
    const { send, answer } = start();
    await send('install', { addRoutes: async () => Promise.reject(new TypeError()) });
    expect(await answer(SCOPE, { mode: 'navigate' })).toBe(`net ${SCOPE}index.html`);
  });

  test('a file that is missing stops it, so the version in use stays', async () => {
    const { send, self } = start({ files: [{ url: 'missing.js', revision: null }] });
    await expect(send('install')).rejects.toThrow('404');
    expect(self.skipWaiting).not.toHaveBeenCalled();
  });
});

describe('a new version', () => {
  const next: Files = [
    { url: 'index.html', revision: 'r2' }, { url: 'assets/app-1.js', revision: null },
  ];

  test('fetches only what changed, then clears earlier versions and nothing else', async () => {
    const first = start();
    await first.send('install');
    await first.caches.open(`workbox-precache-v2-${SCOPE}`);
    await first.caches.open('workbox-precache-v2-https://app.test/habits/');
    await first.caches.open('app https://app.test/habits/ x1');

    const second = start({ files: next, caches: first.caches });
    await second.send('install');
    expect(second.fetched.mock.calls.map(([url]) => url)).toEqual([`${SCOPE}index.html`]);
    await second.send('activate');
    expect(await first.caches.keys()).toEqual([
      'workbox-precache-v2-https://app.test/habits/',
      'app https://app.test/habits/ x1',
      expect.stringContaining(`app ${SCOPE} `),
    ]);
    expect(second.self.clients.claim).toHaveBeenCalledOnce();
  });
});

describe('answering, for browsers without routes', () => {
  test('from the cache; what is not in it from the network', async () => {
    const { send, answer, fetched } = start();
    await send('install');
    fetched.mockClear();
    expect(await answer(`${SCOPE}?from=home`, { mode: 'navigate' })).toBe(`net ${SCOPE}index.html`);
    expect(await answer(`${SCOPE}assets/app-1.js`)).toBe(`net ${SCOPE}assets/app-1.js`);
    expect(fetched).not.toHaveBeenCalled();
    expect(await answer(`${SCOPE}other.txt`)).toBe(`net ${SCOPE}other.txt`);
  });

  test('stays out of syncing and of other apps at the same address', async () => {
    const { answer } = start();
    expect(await answer('https://sync.test/rest/v1/vaults')).toBeUndefined();
    expect(await answer('https://app.test/habits/')).toBeUndefined();
    expect(await answer(SCOPE, { method: 'POST' })).toBeUndefined();
  });
});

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

describe('asked to free the storage', () => {
  const free = (from: string, copies: object[], data: unknown = { type: 'free-storage' }) =>
    start({ copies }).send('message', { data, source: { id: from } });
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout'] }));
  afterEach(() => void vi.useRealTimers());

  test('reloads only copies out of sight that no longer answer', async () => {
    const [asking, frozen] = [copy('asking', 'visible', true), copy('frozen', 'hidden', false)];
    const [working, onScreen] = [copy('working', 'hidden', true), copy('screen', 'visible', false)];
    await free('asking', [asking, frozen, working, onScreen]);
    expect(frozen.navigate).toHaveBeenCalledExactlyOnceWith(frozen.url);
    for (const other of [asking, working, onScreen]) expect(other.navigate).not.toHaveBeenCalled();
  });

  test('never reloads the copy that asked, even if it is out of sight by then', async () => {
    const asking = copy('asking', 'hidden', false);
    await free('asking', [asking]);
    expect(asking.navigate).not.toHaveBeenCalled();
  });

  test('one that cannot be reloaded does not stop the others, and other messages do nothing', async () => {
    const [stubborn, frozen] = [copy('a', 'hidden', false), copy('b', 'hidden', false)];
    stubborn.navigate.mockRejectedValue(new TypeError());
    expect(await free('asking', [stubborn, frozen], 'something else')).toBe(0);
    await free('asking', [stubborn, frozen]);
    expect(frozen.navigate).toHaveBeenCalledOnce();
  });
});

