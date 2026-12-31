
export function kahn<T>(
    nodes: Iterable<T>,
    getDependencies: (node: T) => Iterable<T>
): T[] {
    const indegree = new Map<T, number>();
    const dependents = new Map<T, T[]>();

    for (const node of nodes) {
        indegree.set(node, 0);
        dependents.set(node, []);
    }

    for (const node of indegree.keys()) {
        for (const dependency of getDependencies(node)) {
            if (!indegree.has(dependency)) continue;

            indegree.set(node, indegree.get(node)! + 1);
            dependents.get(dependency)!.push(node);
        }
    }

    const queue: T[] = [];

    for (const [node, degree] of indegree) {
        if (degree === 0) queue.push(node);
    }

    const result: T[] = [];

    for (let i = 0; i < queue.length; i++) {
        const node = queue[i];
        result.push(node);

        for (const dependent of dependents.get(node)!) {
            const degree = indegree.get(dependent)! - 1;
            indegree.set(dependent, degree);

            if (degree === 0) queue.push(dependent);
        }
    }

    if (result.length !== indegree.size) {
        throw new Error("AT @bb-components.Kahn: Dependency cycle detected");
    }

    return result;
}
