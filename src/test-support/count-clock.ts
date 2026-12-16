/**
 * A clock for the token count of #848 that a test drives by hand: no timer
 * and no frame runs until the test says so, and the time moves only when the
 * test moves it. `spend` stands for the time a count takes, so a test can put
 * a count past its bound without waiting for it.
 */
import type { CountClock } from '../ui/statusbar';

export interface DrivenClock {
  readonly clock: CountClock;
  /** Move the time on by `ms`, running every timer due on the way, in order. */
  advance(ms: number): void;
  /** Run what waits for the next frame, as a frame drawn would. */
  draw(): void;
  /** Move the time on by `ms` without running anything: the cost of a count. */
  spend(ms: number): void;
  /** How many timers wait now. */
  pending(): number;
}

/** No more timers run in one `advance` than this; a loop of timers fails the test. */
const MAX_TIMERS_PER_ADVANCE = 1000;

export function drivenClock(): DrivenClock {
  let time = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  let frames: Array<() => void> = [];

  const clock: CountClock = {
    now: () => time,
    setTimeout: (run, ms) => {
      const id = nextId;
      nextId += 1;
      timers.set(id, { at: time + ms, run });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id as number);
    },
    afterDraw: (run) => {
      frames.push(run);
    },
  };

  function earliestDue(until: number): number | null {
    let found: number | null = null;
    for (const [id, timer] of timers) {
      if (timer.at > until) continue;
      if (found === null || timer.at < (timers.get(found)?.at ?? Infinity)) found = id;
    }
    return found;
  }

  return {
    clock,
    advance(ms) {
      const until = time + ms;
      for (let i = 0; i < MAX_TIMERS_PER_ADVANCE; i++) {
        const id = earliestDue(until);
        if (id === null) {
          time = until;
          return;
        }
        const timer = timers.get(id)!;
        timers.delete(id);
        time = Math.max(time, timer.at);
        timer.run();
      }
      throw new Error(`more than ${MAX_TIMERS_PER_ADVANCE} timers in one advance`);
    },
    draw() {
      const waiting = frames;
      frames = [];
      for (const run of waiting) run();
    },
    spend(ms) {
      time += ms;
    },
    pending: () => timers.size,
  };
}
