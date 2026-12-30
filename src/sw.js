// The service worker. It keeps the app's files on the device, so the app opens offline.
//
// It must never stand between the app and those files. Android freezes background
// processes, and a service worker can live in one. A page that has to wait for a frozen
// worker never arrives: the installed app stayed on its logo while a browser tab worked.
// So the browser is told in advance to answer from the cache by itself (addRoutes). The
// fetch handler is only for browsers that don't know how to yet.

/** The app's files, filled in by the build: { url, revision } each. */
const FILES = self.__WB_MANIFEST;
const SCOPE = self.registration.scope;
const OWN_CACHES = `app ${SCOPE} `;
/** One cache per version, named after what is in it. */
const CACHE = OWN_CACHES + fingerprint(FILES);

function fingerprint(files) {
  let hash = 0;
  for (const char of files.map((file) => file.url + file.revision).join()) {
    hash = (hash * 31 + char.charCodeAt(0)) | 0;
  }
  return (hash >>> 0).toString(36);
}

async function keepFiles() {
  const cache = await caches.open(CACHE);
  await Promise.all(
    FILES.map(async ({ url, revision }) => {
      const address = new URL(url, SCOPE).href;
      // No revision: the name changes with the content, so an earlier copy still holds.
      const earlier = revision === null ? await caches.match(address) : undefined;
      const response = earlier ?? (await fetch(address, { cache: 'no-cache' }));
      if (!response.ok) throw new Error(`${address} answered ${response.status}`);
      // Opening the app asks for its address, not for index.html.
      if (url === 'index.html') await cache.put(SCOPE, response.clone());
      await cache.put(address, response);
    }),
  );
}

async function answerWithoutThisWorker(event) {
  if (!event.addRoutes) return;
  const ownFiles = new URLPattern({ pathname: `${new URL(SCOPE).pathname}*`, baseURL: SCOPE });
  await event.addRoutes([
    // What isn't in the cache comes from the network.
    { condition: { urlPattern: ownFiles, requestMethod: 'GET' }, source: { cacheName: CACHE } },
    { condition: { urlPattern: new URLPattern({}) }, source: 'network' },
  ]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(answerWithoutThisWorker(event).catch(() => {})); // the handler still works
  event.waitUntil(keepFiles().then(() => self.skipWaiting()));
});

async function takeOver() {
  const names = await caches.keys();
  const outdated = names.filter(
    (name) =>
      name !== CACHE &&
      (name.startsWith(OWN_CACHES) || name === `workbox-precache-v2-${SCOPE}`), // used until 2026
  );
  await Promise.all(outdated.map((name) => caches.delete(name)));
  await self.clients.claim();
}

self.addEventListener('activate', (event) => event.waitUntil(takeOver()));

async function answer(request) {
  const cache = await caches.open(CACHE);
  const page = request.mode === 'navigate' ? SCOPE : request;
  return (await cache.match(page)) ?? fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'GET' && request.url.startsWith(SCOPE)) {
    event.respondWith(answer(request));
  }
});

// The installed app and every browser tab of it share one storage. A copy frozen in the
// middle of a save keeps the next one waiting for it. The waiting copy asks here: copies
// out of sight that no longer answer are reloaded, which lets go of the storage.

const ANSWER_MS = 1000;

function isRunning(copy) {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => resolve(true);
    setTimeout(() => resolve(false), ANSWER_MS);
    copy.postMessage({ type: 'are-you-there' }, [port2]);
  });
}

async function reloadFrozenCopies(askedBy) {
  const copies = await self.clients.matchAll({ type: 'window' });
  await Promise.all(
    copies.map(async (copy) => {
      if (copy.id === askedBy || copy.visibilityState === 'visible') return;
      if (await isRunning(copy)) return;
      await copy.navigate(copy.url).catch(() => {});
    }),
  );
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'free-storage') {
    event.waitUntil(reloadFrozenCopies(event.source?.id));
  }
});
