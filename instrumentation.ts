/**
 * instrumentation.ts — Next.js server startup hook.
 *
 * Next.js calls register() once when the server process starts (before any
 * request is handled). We use it to start the file-watcher eagerly so it is
 * ready even if the dashboard is not open when Cowork writes to done/.
 *
 * Docs: https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 */
export async function register() {
  // Only run in the Node.js runtime, not Edge / build workers
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startWatcher } = await import('./lib/fileWatcher')
    startWatcher()
  }
}
