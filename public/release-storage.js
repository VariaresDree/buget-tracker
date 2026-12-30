// Part of the service worker (vite.config.ts adds it).
//
// The installed app and every browser tab of it share one storage. Android can freeze
// a copy in the background in the middle of a save, and what that copy was holding then
// keeps the next one waiting for a minute, on a screen that looks stuck. The waiting
// copy asks here: copies out of sight that no longer answer are reloaded, which lets go.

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
