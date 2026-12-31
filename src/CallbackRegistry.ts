
import type { UserCallbacks } from "bloxd-types";
import { kahn } from "./Kahn";
import { Logger } from "./Logger";

const ERRORED = Symbol("ERRORED");

type Callback<T extends UserCallbacks> = (typeof globalThis)[T];
type CallbackResult<T extends UserCallbacks> =
    ReturnType<Callback<T>> | void;

type CallbackEntry<T extends UserCallbacks> = {
    callback: Callback<T>;
    deps: Callback<T>[];
};

type ReturnValueDecider<T extends UserCallbacks> = (
    returnValuesSet: Set<CallbackResult<T>>,
    returnValuesArr: CallbackResult<T>[],
    ...params: Parameters<Callback<T>>
) => CallbackResult<T>;

export class CallbackRegistry {
    zReg: {
        [K in UserCallbacks]?: Callback<K>[];
    } = {};

    zHaultedReg: {
        [K in UserCallbacks]?: CallbackEntry<K>[];
    } = {};

    zRvDeciders: {
        [K in UserCallbacks]?: ReturnValueDecider<K>;
    } = {};

    zInitialized = false;

    setDecider<T extends UserCallbacks>(
        callbackName: T,
        decider: ReturnValueDecider<T>,
    ) {
        if (this.zInitialized) {
            throw new Error(
                "at CallbackRegistry: cannot set a decider after initialization",
            );
        }
//@ts-ignore
        this.zRvDeciders[callbackName] = decider;
    }

    execute<T extends UserCallbacks>(
        callbackName: T,
        ...args: Parameters<Callback<T>>
    ): CallbackResult<T> {
        if (!this.zInitialized) {
            throw new Error(
                "at CallbackRegistry: tried to execute before initialization",
            );
        }

        const callbacks = this.zReg[callbackName] ?? [];

        const set = new Set<CallbackResult<T>>();
        const arr: CallbackResult<T>[] = [];

        for (const cb of callbacks) {
            let val: typeof ERRORED | ReturnType<Callback<T>>;

            try {
                val = (cb as (...args: Parameters<Callback<T>>) => ReturnType<Callback<T>>)(...args);
            } catch (e) {
                Logger.error(
                    "Error at CallbackRegistry.execute (" + callbackName + "):",
                    Logger.errorToString(e),
                );

                val = ERRORED;
            }

            if (val === ERRORED) continue;

            set.add(val);
            arr.push(val);
        }

        const decider = this.zRvDeciders[callbackName];

        if (decider) {
            return decider(set, arr, ...args);
        }
    }

    add<T extends UserCallbacks>(
        callbackName: T,
        callback: Callback<T>,
        deps: Callback<T>[] = [],
    ) {
        if (this.zInitialized) {
            throw new Error(
                "at CallbackRegistry: tried to add but has already initialized",
            );
        }

        this.zHaultedReg[callbackName] ??= [];

        this.zHaultedReg[callbackName]!.push({
            callback,
            deps,
        });
    }

    initialize() {
        if (this.zInitialized) {
            throw new Error("Caught reinit at CallbackRegistry");
        }

        const registered: typeof this.zReg = {};

        for (const callbackName of Object.keys(this.zHaultedReg) as UserCallbacks[]) {
            const entries = this.zHaultedReg[callbackName]!;

            const map = new Map<
                Callback<typeof callbackName>,
                Callback<typeof callbackName>[]
            >();

            for (const entry of entries) {
                if (map.has(entry.callback)) {
                    throw new Error(
                        `at CallbackRegistry: duplicate callback registration for "${callbackName}"`,
                    );
                }

                map.set(entry.callback, entry.deps);
            }

            const callbacks = entries.map(entry => entry.callback);
            const registeredSet = new Set(callbacks);

            for (const entry of entries) {
                for (const dependency of entry.deps) {
                    if (!registeredSet.has(dependency)) {
                        throw new Error(
                            `at CallbackRegistry: unresolved dependency for "${callbackName}"`,
                        );
                    }
                }
            }

            registered[callbackName] = kahn(
                callbacks,
                callback => map.get(callback) ?? [],
            );
        }

        this.zReg = registered;
        this.zInitialized = true;
        this.zHaultedReg = {};
    }
}

export namespace ChatSystem {
    export namespace ReturnValueDeciders {
        export function anyNotUndefined(
            set: Set<unknown>,
            arr: unknown[],
        ) {
            return arr.find(value => typeof value !== "undefined");
        }
    }
}
