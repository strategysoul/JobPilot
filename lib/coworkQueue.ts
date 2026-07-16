/**
 * Shared path constants for the Cowork file-handoff queue.
 *
 * Flow:
 *   1. /api/optimize writes the Claude prompt to PENDING_DIR/{jobId}-{ts}.txt
 *   2. Cowork (external process) reads that file, runs it through Claude, and
 *      drops a JSON response into DONE_DIR/{jobId}-{ts}.txt
 *   3. /api/cowork polls DONE_DIR for that filename and returns the result
 *
 * Done file format (written by Cowork):
 *   { "resumeVariant": "...", "coverLetter": "..." }
 */

import { join } from 'path'

export const QUEUE_BASE        = join(process.cwd(), 'job-pilot', 'cowork-queue')
export const PENDING_DIR       = join(QUEUE_BASE, 'pending')
export const DONE_DIR          = join(QUEUE_BASE, 'done')
export const DEAD_LETTER_DIR   = join(QUEUE_BASE, 'dead-letter')

// Match Method uses the same done/ folder but prefixes filenames with "match-"
// so the file watcher can route them to the match processing path.
export const MATCH_PENDING_DIR = PENDING_DIR   // same folder, Cowork picks up all .txt files
export const MATCH_DONE_DIR    = DONE_DIR
