// The installed app and any browser tab of it share one storage. When one of them is
// frozen while holding on to it, the others wait. See public/release-storage.js.

/** Tells the service worker that this copy is running, so it is left alone. */
export function answerServiceWorker(): void {
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'are-you-there') event.ports[0]?.postMessage('here');
  });
}

/** Has copies that are frozen in the background reloaded, so they let go of the storage. */
export async function freeStorage(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration();
  registration?.active?.postMessage({ type: 'free-storage' });
}

/** Start the app afresh, in its newest version. Kept here so tests can watch it. */
export function reloadApp(): void {
  location.reload();
}
