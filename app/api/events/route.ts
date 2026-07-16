/**
 * GET /api/events
 *
 * Server-Sent Events endpoint.
 * - Starts the file watcher singleton on first connection (idempotent).
 * - Keeps each client connection alive with a 25-second comment ping.
 * - Sends `job_ready` events when the watcher persists a new resume.
 *
 * The frontend subscribes with:
 *   const es = new EventSource('/api/events')
 *   es.addEventListener('job_ready', handler)
 */

import { startWatcher, subscribeSse, unsubscribeSse } from '@/lib/fileWatcher'

// Always dynamic — never cache or statically generate this route
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const enc = new TextEncoder()

export function GET() {
  // Idempotent — starts the fs.watch singleton only once per process
  startWatcher()

  let ctrl: ReadableStreamDefaultController<Uint8Array>
  let heartbeat: ReturnType<typeof setInterval>

  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      ctrl = c
      subscribeSse(ctrl)

      // Confirm connection to the client
      ctrl.enqueue(enc.encode(': connected\n\n'))

      // Keepalive ping every 25 s (prevents proxy / browser timeouts at 30–60 s)
      heartbeat = setInterval(() => {
        try { ctrl.enqueue(enc.encode(': ping\n\n')) }
        catch { clearInterval(heartbeat) }
      }, 25_000)
    },
    cancel() {
      clearInterval(heartbeat)
      unsubscribeSse(ctrl)
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type':      'text/event-stream',
      'Cache-Control':     'no-cache, no-transform',
      'Connection':        'keep-alive',
      'X-Accel-Buffering': 'no',   // disable nginx output buffering
    },
  })
}
