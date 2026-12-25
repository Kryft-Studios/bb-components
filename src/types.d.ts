type ReturnType<T extends (...args: any[]) => any> =
    T extends (...args: any[]) => infer R ? R : any;

type Parameters<T extends (...args: any[]) => any> =
    T extends (...args: infer P) => any ? P : never;

type AnyObject = Record<string, any>
type PlayerCallback<OtherArgs extends any[] = [], Result = void> = (myId: string, ...special:OtherArgs) => Result