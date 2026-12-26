export const inboxIntervals = {
  messages: 5_000,
  conversations: 10_000,
  unread: 15_000,
  details: 15_000,
  notes: 15_000,
  review: 20_000,
} as const;

export type PollStatus = "updating" | "offline" | "reconnecting" | "idle";

function isRetryable(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return (
    status === undefined || status === 408 || status === 429 || status >= 500
  );
}

export function pollInbox({
  interval,
  once = false,
  run,
  onError,
  onStatus,
}: {
  interval: number;
  once?: boolean;
  run: (signal: AbortSignal) => Promise<void>;
  onError: (error: unknown, retrying: boolean) => void;
  onStatus: (status: PollStatus) => void;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let failures = 0;
  let retryAt = 0;
  let stopped = false;
  let paused = false;
  let hasSucceeded = false;

  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void tick(), Math.min(2_147_483_647, delay));
  }

  async function tick() {
    if (stopped || paused || request) return;
    const wait = retryAt - Date.now();
    if (wait > 0) {
      schedule(wait);
      return;
    }
    const current = new AbortController();
    request = current;
    const jitter = 0.9 + Math.random() * 0.2;
    let delay = interval * jitter;
    if (!hasSucceeded && !failures) onStatus("updating");
    try {
      await run(current.signal);
      if (current.signal.aborted) return;
      failures = 0;
      hasSucceeded = true;
      retryAt = 0;
      onStatus("idle");
      if (once) stop();
    } catch (error) {
      if (current.signal.aborted) return;
      const retrying = isRetryable(error);
      onError(error, retrying);
      if (!retrying) {
        stop();
        return;
      }
      failures += 1;
      const retryAfter =
        (error as { retryAfterMs?: number } | null)?.retryAfterMs ?? 0;
      retryAt = Date.now() + retryAfter;
      delay = Math.max(
        retryAfter,
        Math.min(60_000, interval * 2 ** failures * jitter),
      );
      onStatus("reconnecting");
    } finally {
      request = undefined;
      if (!stopped && !paused) schedule(current.signal.aborted ? 0 : delay);
    }
  }

  function updateAvailability() {
    if (stopped) return;
    const offline = !navigator.onLine;
    const unavailable = offline || document.visibilityState === "hidden";
    if (unavailable) {
      paused = true;
      clearTimeout(timer);
      request?.abort();
      if (offline) onStatus("offline");
    } else if (paused) {
      paused = false;
      onStatus("reconnecting");
      void tick();
    }
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    request?.abort();
    document.removeEventListener("visibilitychange", updateAvailability);
    window.removeEventListener("online", updateAvailability);
    window.removeEventListener("offline", updateAvailability);
  }

  document.addEventListener("visibilitychange", updateAvailability);
  window.addEventListener("online", updateAvailability);
  window.addEventListener("offline", updateAvailability);
  updateAvailability();
  void tick();
  return stop;
}
