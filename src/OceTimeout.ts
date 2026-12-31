
/**
 * stp (v2) - simple timeouts polyfill
 * Made by Ocelote - CC0 / Public Domain
 * No credit required.
 *
 * @packageDocumentation
 */

import { CallbackRegistry } from "./CallbackRegistry";

type TimeoutCallback = (...args: any[]) => unknown;

type TimerId = number;

type TimerEntry = [
    callback: () => unknown,
    id: TimerId,
    intervalTicks?: number
];

type TimerLocation = [
    entries: TimerEntry[],
    index: number
];

export function setTimeout(
    cb: TimeoutCallback | string,
    ms: number,
    ...args: any[]
): TimerId {
    if (typeof cb === "string") {
        const source = cb;
        cb = () => (0, eval)(source);
    }

    const ticks = ms / 50 >>> 0;
    const useTick = setTimeout.c + ticks;

    setTimeout.d[useTick] ||= [];

    const entries = setTimeout.d[useTick];

    entries[entries.length] = [
        () => (cb as TimeoutCallback)(...args),
        setTimeout.i
    ];

    setTimeout.r[setTimeout.i] = [
        entries,
        entries.length - 1
    ];

    return setTimeout.i++;
}

export namespace setTimeout {
    export let d: Record<number, TimerEntry[]> = {};
    export let r: Record<number, TimerLocation> = {};
    export let q: Record<number, unknown> = {};

    export let c = 0;
    export let i = 0;

    //@ts-ignore
    export let t: () => void;
}

export function clearTimeout(id: TimerId): void {
    const location = setTimeout.r[id];

    if (!location) return;

    const entries = location[0];
    const index = location[1];

    delete entries[index];
    delete setTimeout.r[id];
}

export function setInterval(
    cb: TimeoutCallback | string,
    ms: number,
    ...args: any[]
): TimerId {
    if (typeof cb === "string") {
        const source = cb;
        cb = () => (0, eval)(source);
    }

    let ticks = ms / 50 >>> 0;
    ticks = ticks > 1 ? ticks : 1;

    const useTick = setTimeout.c + ticks;

    setTimeout.d[useTick] ||= [];

    const entries = setTimeout.d[useTick];

    entries[entries.length] = [
        () => (cb as TimeoutCallback)(...args),
        setTimeout.i,
        ticks
    ];

    setTimeout.r[setTimeout.i] = [
        entries,
        entries.length - 1
    ];

    return setTimeout.i++;
}

export function clearInterval(id: TimerId): void {
    clearTimeout(id);
}

export function setImmediate(
    cb: TimeoutCallback,
    ...args: any[]
): TimerId {
    return setTimeout(cb, 0, ...args);
}

export function clearImmediate(id: TimerId): void {
    clearTimeout(id);
}

// idk oce didnt impl this
/**
 * TODO: Implement a proper microtask queue.
 */
export function queueMicroTask(cb: () => void): void {
    throw new Error("queueMicroTask is not implemented");
}

// Timing configuration
{
    const desiredTps = 20;
    const changeRate = 0.001;

    const desiredMs = 1000 / desiredTps;
    const crComp = 1 - changeRate;

    let actualMs = desiredMs;
    let last = api.now();

    //@ts-ignore
    setTimeout.t = () => {
        const now = api.now();
        const diff = now - last;

        actualMs += diff * changeRate;
        last = now;

        while (actualMs >= desiredMs) {
            last = now;
            actualMs *= crComp;

            const spot = setTimeout.d[setTimeout.c];

            if (!spot) {
                setTimeout.c++;
                return;
            }

            spot.forEach((entry, index) => {
                const cb = entry[0];
                const id = entry[1];

                try {
                    cb();
                } catch (e) {
                    const error = e as Error;

                    api.broadcastMessage(
                        (entry[2] ? "Interval error: " : "Timeout error: ") +
                        error.name + ": " + error.message,
                        { color: "#ff9d87" }
                    );
                }

                if (entry[2] && spot[index]) {
                    const ticks = entry[2];
                    const useTick = setTimeout.c + ticks;

                    setTimeout.d[useTick] ||= [];

                    const entries = setTimeout.d[useTick];

                    entries[entries.length] = [
                        cb,
                        id,
                        ticks
                    ];

                    setTimeout.r[id] = [
                        entries,
                        entries.length - 1
                    ];
                } else {
                    delete setTimeout.r[id];
                }

                delete spot[index];
            });

            delete setTimeout.d[setTimeout.c];
            setTimeout.c++;
        }
    };
}
export const tick = setTimeout.t;
export function plug(cr: CallbackRegistry){
  cr.add("tick",()=>tick())
}