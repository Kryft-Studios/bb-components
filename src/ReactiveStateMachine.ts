
import mitt from "mitt";

type Listener = (...args: any[]) => void;

interface EventChannel {
    (...args: any[]): void;
    readonly listeners: readonly Listener[];
    readonly length: number;
    toArray(): Listener[];
    [Symbol.iterator](): Iterator<Listener>;
}

interface ClassEvents {
    $on(event: string, callback: Listener): () => void;
    $emit(event: string, ...args: any[]): void;
}

type ReactiveValue<T> =
    T extends (...args: any[]) => any ? T :
    T extends readonly any[] ? T :
    T extends object ? ReactiveNode<T> :
    T;

type ReactiveNode<T extends object> = {
    (event: string): EventChannel;
    (event: string, callback: Listener): void;
} & {
    [K in keyof T]: ReactiveValue<T[K]>;
};

function isPlainObject(value: unknown): value is Record<string, any> {
    if (value === null || typeof value !== "object") return false;

    const prototype = Object.getPrototypeOf(value);

    return prototype === Object.prototype || prototype === null;
}

export function RSM<T extends object = Record<string, any>>(
    initial: T = {} as T
): ReactiveNode<T> {
    type Events = Record<string, unknown[]>;

    const events = mitt<Events>();

    const listeners = new Map<string, Listener[]>();
    const cache = new Map<object, any>();

    function getEvent(eventName: string): EventChannel {
        const channel = function (...args: any[]) {
            events.emit(eventName, args);
        };

        return new Proxy(channel, {
            get(target, property, receiver) {
                const current = listeners.get(eventName) ?? [];

                if (property === "listeners") {
                    return current.slice();
                }

                if (property === "length") {
                    return current.length;
                }

                if (property === "toArray") {
                    return () => current.slice();
                }

                if (property === Symbol.iterator) {
                    return current[Symbol.iterator].bind(current);
                }

                if (typeof property === "string" && /^\d+$/.test(property)) {
                    return current[Number(property)];
                }

                return Reflect.get(target, property, receiver);
            }
        }) as EventChannel;
    }

    function createClassProxy<T extends object>(value: T): T & ClassEvents {
        const cached = cache.get(value);
        if (cached) return cached;

        const classEvents = mitt<Events>();

        const proxy = new Proxy(value, {
            get(target, property, receiver) {
                if (property === "$on") {
                    return (event: string, callback: Listener) => {
                        const handler = (args: unknown[]) => callback(...args);

                        classEvents.on(event, handler);

                        return () => classEvents.off(event, handler);
                    };
                }

                if (property === "$emit") {
                    return (event: string, ...args: any[]) => {
                        classEvents.emit(event, args);
                    };
                }

                const result = Reflect.get(target, property, target);

                // Preserve class methods and private-field compatibility.
                return typeof result === "function"
                    ? result.bind(target)
                    : result;
            },

            set(target, property, newValue) {
                const previous = Reflect.get(target, property, target);

                const success = Reflect.set(target, property, newValue, target);

                if (success && !Object.is(previous, newValue)) {
                    classEvents.emit("change", [{
                        property,
                        value: newValue,
                        previous
                    }]);
                }

                return success;
            },

            deleteProperty(target, property) {
                const previous = Reflect.get(target, property, target);

                const success = Reflect.deleteProperty(target, property);

                if (success) {
                    classEvents.emit("change", [{
                        property,
                        previous,
                        deleted: true
                    }]);
                }

                return success;
            }
        });

        cache.set(value, proxy);

        return proxy as T & ClassEvents;
    }

    function createNode<T extends object>(state: T): ReactiveNode<T> {
        const cached = cache.get(state);
        if (cached) return cached;

        const target = function (eventName: string, callback?: Listener) {
            if (typeof eventName !== "string") {
                throw new Error("Event name must be a string");
            }

            if (callback === undefined) {
                return getEvent(eventName);
            }

            if (typeof callback !== "function") {
                throw new Error("Listener must be a function");
            }

            let list = listeners.get(eventName);

            if (!list) {
                list = [];
                listeners.set(eventName, list);
            }

            list.push(callback);

            events.on(eventName, (args) => callback(...args));
        };

        const proxy = new Proxy(target, {
            get(target, property, receiver) {
                if (property === "then") return undefined;

                if (Reflect.has(target, property)) {
                    return Reflect.get(target, property, receiver);
                }

                const value = Reflect.get(state, property, state);

                if (value === null || typeof value !== "object") {
                    return value;
                }

                if (isPlainObject(value)) {
                    return createNode(value);
                }

                return createClassProxy(value);
            },

            set(target, property, newValue) {
                return Reflect.set(state, property, newValue, state);
            },

            deleteProperty(target, property) {
                return Reflect.deleteProperty(state, property);
            },

            has(target, property) {
                return Reflect.has(state, property) ||
                    Reflect.has(target, property);
            },

            ownKeys() {
                return Reflect.ownKeys(state);
            },

            getOwnPropertyDescriptor(target, property) {
                return Reflect.getOwnPropertyDescriptor(state, property) ?? {
                    configurable: true,
                    enumerable: false,
                    writable: false,
                    value: Reflect.get(target, property)
                };
            }
        });

        cache.set(state, proxy);

        return proxy as ReactiveNode<T>;
    }

    return createNode(initial);
}
