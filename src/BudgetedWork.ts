
import { CallbackRegistry } from "./CallbackRegistry";
import { Logger } from "./Logger";

/**
 * Cooperative generator scheduler for spreading work across Bloxd ticks.
 *
 * The game must call {@link tick} once per runtime tick. Workers run until
 * they finish, the runtime approaches its interrupt budget, or they yield
 * {@link NEXT_TICK}.
 */
export namespace BWF {
  /** Yield this value to resume a worker on a later game tick. */
  export const NEXT_TICK = Symbol("BWF.NEXT_TICK");

  /** Read-only scheduler state shared by all workers. */
  export interface GlobalStateHook {
    tick: number;
    wasSameTick: boolean;
  }

  /** Per-worker scheduler state, updated before each generator step. */
  export interface LocalStateHook {
    isHurrying: boolean;
    runsThisTick: number;
  }

  /** Values a worker can yield to control when it resumes. */
  export type WorkYield = typeof NEXT_TICK | void;

  /** Generator consumed by the scheduler. */
  export type WorkerGenerator = Generator<
    WorkYield,
    void,
    void
  >;

  /** Creates a worker generator from the scheduler hooks. */
  export type Work = (
    globalStateHook: GlobalStateHook,
    localStateHook: LocalStateHook,
  ) => WorkerGenerator;

  interface Worker {
    generator: WorkerGenerator;
    local: LocalStateHook;
    lastRunTick: number;
  }

  const workers = new Map<string, Worker>();

  let tickNumber = 0;
  let nextId = 0;
  let isTicking = false;

  const globalStateHook: GlobalStateHook = {
    tick: 0,
    wasSameTick: false,
  };

  function removeIfCurrent(id: string, worker: Worker) {
    if (workers.get(id) !== worker) return false;

    workers.delete(id);
    return true;
  }

  function resume(
    id: string,
    worker: Worker,
    hurrying: boolean,
  ): IteratorResult<WorkYield, void> | undefined {
    if (workers.get(id) !== worker) return;

    const wasSameTick = worker.lastRunTick === tickNumber;

    globalStateHook.tick = tickNumber;
    globalStateHook.wasSameTick = wasSameTick;

    worker.local.isHurrying = hurrying;
    worker.local.runsThisTick = wasSameTick
      ? worker.local.runsThisTick + 1
      : 1;

    worker.lastRunTick = tickNumber;

    try {
      const result = worker.generator.next();

      if (result.done) {
        removeIfCurrent(id, worker);
      }

      return result;
    } catch (e) {
      removeIfCurrent(id, worker);

      Logger.error(
        "[BWF.FENCEDFAIL]: Worker removed after an error:",
        Logger.errorToString(e),
      );

      return;
    }
  }

  /** Registers a worker and returns its ID. Throws if the ID is already in use. */
  export function assign(work: Work, id?: string): string {
    const workerId = id ?? (nextId++).toString(36);

    if (workers.has(workerId)) {
      throw new Error(`[BWF.DUPLICATEID]: ${workerId}`);
    }

    const local: LocalStateHook = {
      isHurrying: false,
      runsThisTick: 0,
    };

    const generator = work(globalStateHook, local);

    workers.set(workerId, {
      generator,
      local,
      lastRunTick: -1,
    });

    return workerId;
  }

  /** Removes a worker by ID. Returns `false` if no worker had that ID. */
  export function remove(id: string): boolean {
    if (!workers.delete(id)) {
      Logger.error("[BWF.UNKNOWNID]: Attempted to remove:", id);
      return false;
    }

    return true;
  }

  /** Checks whether a worker is currently registered. */
  export function has(id: string): boolean {
    return workers.has(id);
  }

  /** Advances registered workers within the runtime's current tick budget. */
  export function tick() {
    if (isTicking) {
      Logger.error("[BWF.REENTRANT]: Attempted to run tick recursively.");
      return;
    }

    isTicking = true;
    tickNumber++;

    const snapshot = [...workers.entries()];
    const deferred = new Set<Worker>();

    try {
      while (!api.isNearInterrupt()) {
        let didRun = false;

        for (const [id, worker] of snapshot) {
          if (api.isNearInterrupt()) break;
          if (deferred.has(worker)) continue;
          if (workers.get(id) !== worker) continue;

          didRun = true;

          const result = resume(id, worker, false);

          if (!result) continue;

          if (result.value === NEXT_TICK) {
            deferred.add(worker);
          }
        }

        if (!didRun) break;
      }
    } finally {
      isTicking = false;
      globalStateHook.wasSameTick = false;
    }
  }

  /** Result of attempting to advance one worker immediately. */
  export type HurryResult =
    | "completed"
    | "budget-exhausted"
    | "step-limit"
    | "not-found"
    | "scheduler-busy";

  /** Advances one worker immediately until it finishes or reaches a limit. */
  export function hurry(
    id: string,
    maxSteps: number = 1000,
  ): HurryResult {
    if (isTicking) return "scheduler-busy";

    const worker = workers.get(id);

    if (!worker) return "not-found";

    worker.local.isHurrying = true;

    for (let i = 0; i < maxSteps; i++) {
      if (api.isNearInterrupt()) {
        worker.local.isHurrying = false;
        return "budget-exhausted";
      }

      const result = resume(id, worker, true);

      if (!result) {
        return "completed";
      }

      if (result.done) {
        return "completed";
      }

      if (workers.get(id) !== worker) {
        return "completed";
      }
    }

    worker.local.isHurrying = false;
    return "step-limit";
  }

  /** Attempts to hurry each worker, returning the result by worker ID. */
  export function hurryAll(
    maxStepsPerWorker: number = 1000,
  ): Map<string, HurryResult> {
    if (isTicking) return new Map();

    const snapshot = [...workers.keys()];
    const results = new Map<string, HurryResult>();

    for (const id of snapshot) {
      if (api.isNearInterrupt()) break;

      results.set(id, hurry(id, maxStepsPerWorker));
    }

    return results;
  }

  /** Returns the number of currently registered workers. */
  export function getWorkerCount(): number {
    return workers.size;
  }
  export function plug(cr: CallbackRegistry){
    cr.add("tick", tick)
  }
}
