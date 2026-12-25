function CallbackRunner<Callback extends (...args: any[]) => any>(
  callbacks: Callback[],
  config: {
    returnValueDecider(
      rvSet: Set<ReturnType<Callback>>,
      rvArray: ReturnType<Callback>[]
    ): ReturnType<Callback>
  }
) {
  return function(...args: Parameters<Callback>) {
    const arr: ReturnType<Callback>[] = [];
    const set = new Set<ReturnType<Callback>>();

    const FLAG_FENCED_FAIL = Symbol();

    for (const a of callbacks) {
      let rv: ReturnType<Callback> | typeof FLAG_FENCED_FAIL;

      try {
        rv = a(...args);
      } catch (e) {
        rv = FLAG_FENCED_FAIL;
      }

      if (rv === FLAG_FENCED_FAIL) continue;

      set.add(rv);
      arr.push(rv);
    }

    return config.returnValueDecider(set, arr);
  };
}