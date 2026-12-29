/** Utility type that extracts a function's return type. */
type ReturnType<T extends (...args: any[]) => any> =
    T extends (...args: any[]) => infer R ? R : any;

/** Utility type that extracts a function's parameter tuple. */
type Parameters<T extends (...args: any[]) => any> =
    T extends (...args: infer P) => any ? P : never;

/** Shorthand for an object with string keys and unconstrained values. */
type AnyObject = Record<string, any>
/** Callback receiving a player ID followed by additional typed parameters. */
type PlayerCallback<OtherArgs extends any[] = [], Result = void> = (myId: string, ...special:OtherArgs) => Result