/**
 * extract-queue.js — the sequential-extraction gate.
 *
 * The planner's directive: "20 files per message must not mean 20 concurrent
 * parses." Browsers will happily run every extraction at once — each full-buffer
 * tool can hold a 150 MB file in memory at the same time, which would crash a
 * low-end device. `runExclusive` queues every call and runs it one at a time:
 * one extraction completes before the next begins. A failure in one task does
 * not poison the queue.
 *
 * The gate is deliberately module-local (not a counter on file windows), so
 * 20 files attached in one message serialize automatically.
 */

let tail = Promise.resolve();
let queued = 0; // test-visible depth counter
let running = false; // test-visible: whether a task is in flight

function enqueue(task) {
  queued += 1;
  // the internal chain always swallows failures so one bad extraction does
  // not poison the queue for later callers
  const run = tail
    .catch(() => {})
    .then(async () => {
      running = true;
      queued -= 1;
      try {
        return await task();
      } finally {
        running = false;
      }
    });
  tail = run.catch(() => {});
  return run;
}

/**
 * Run `task` exclusively, one at a time. Every caller gets the real result or
 * the real error; the internal chain swallows nothing.
 */
export async function runExclusive(task) {
  return enqueue(task);
}

/** Test/introspection hooks (not part of the public API). */
export function __queueDepth() {
  return queued;
}

export function __queueRunning() {
  return running;
}
