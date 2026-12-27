import { Logger } from "./Logger";

export namespace BWF {
  export type Work = (hooks: { wasSameTick: boolean }) => Generator;
  export interface InternalState {
    gen: Generator;
    hook: { wasSameTick: boolean };
  }
  export const yieldFns: InternalState[] = [];
  export function registerWork(work: Work) {
    const hook = { wasSameTick: false };
    try {
      yieldFns.push({ gen: work(hook), hook });
    } catch (error) {
      Logger.error("[BWF.REGISTER.FAIL]", error instanceof Error ? error.stack ?? error.message : error);
    }
  }
  export function tick() {
    let sameTick = false;
    while (!api.isNearInterrupt()&&yieldFns.length>0) {
      for (let i = yieldFns.length - 1; i >= 0 && !api.isNearInterrupt(); i--) {
        const yf = yieldFns[i];
        yf.hook.wasSameTick = sameTick;
        try {
          if (yf.gen.next().done) yieldFns.splice(i, 1);
        } catch (e) {
          Logger.error("[BWF.FENCEDFAIL]:", Logger.errorToString(e), "\n Worker was removed.");
          yieldFns.splice(i, 1)
        }
      }
      sameTick = true;
    }
  }
}