
/**
 * Creates a callback runner that respects declared callback dependencies.
 *
 * This is an internal utility: callback dependencies are topologically ordered,
 * callbacks whose dependencies fail are skipped, and successful return values
 * are passed to the configured result decider.
 */
type CallbackFn = (...args: any[]) => any;

interface DependedCallback<Callback extends CallbackFn> {
  dependencies: Callback[];
  callback: Callback;
}

function CallbackRunner<Callback extends CallbackFn>(
  callbacks: (Callback | DependedCallback<Callback>)[],
  config: {
    returnValueDecider(
      rvSet: Set<ReturnType<Callback>>,
      rvArray: ReturnType<Callback>[]
    ): ReturnType<Callback>;
  }
) {
  // Build the dependency graph.
  const nodes = new Map<Callback, Set<Callback>>();

  for (const entry of callbacks) {
    const callback =
      typeof entry === "function" ? entry : entry.callback;

    if (!nodes.has(callback)) {
      nodes.set(callback, new Set());
    }
  }

  for (const entry of callbacks) {
    if (typeof entry === "function") continue;

    const dependencies = nodes.get(entry.callback)!;

    for (const dependency of entry.dependencies) {
      if (!nodes.has(dependency)) {
        throw new Error("Unregistered callback dependency");
      }

      dependencies.add(dependency);
    }
  }

  // Kahn's topological sorting.
  const indegree = new Map<Callback, number>();
  const dependents = new Map<Callback, Callback[]>();

  for (const [callback, dependencies] of nodes) {
    indegree.set(callback, dependencies.size);

    for (const dependency of dependencies) {
      let list = dependents.get(dependency);

      if (!list) {
        dependents.set(dependency, list = []);
      }

      list.push(callback);
    }
  }

  const queue: Callback[] = [];

  for (const [callback, degree] of indegree) {
    if (degree === 0) queue.push(callback);
  }

  const executionOrder: Callback[] = [];

  for (let i = 0; i < queue.length; i++) {
    const callback = queue[i];

    executionOrder.push(callback);

    for (const dependent of dependents.get(callback) ?? []) {
      const degree = indegree.get(dependent)! - 1;

      indegree.set(dependent, degree);

      if (degree === 0) queue.push(dependent);
    }
  }

  if (executionOrder.length !== nodes.size) {
    throw new Error("Circular callback dependency detected");
  }

  // Execute in topological order.
  return function(...args: Parameters<Callback>) {
    const arr: ReturnType<Callback>[] = [];
    const set = new Set<ReturnType<Callback>>();
    const succeeded = new Set<Callback>();

    for (const callback of executionOrder) {
      const dependencies = nodes.get(callback)!;

      let ready = true;

      for (const dependency of dependencies) {
        if (!succeeded.has(dependency)) {
          ready = false;
          break;
        }
      }

      if (!ready) continue;

      try {
        const rv = callback(...args);

        succeeded.add(callback);
        set.add(rv);
        arr.push(rv);
      } catch {
        continue;
      }
    }

    return config.returnValueDecider(set, arr);
  };
}
