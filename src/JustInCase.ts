import { Logger } from "./Logger";

/**
 * Checks whether a nested property path exists.
 *
 * Pass a description, the root object, then each property key or array index.
 * Returns `true` only when the final value is non-null; an incomplete path is
 * logged and returns `false`.
 *
 * @example
 * JICTreeCheck("Player data", players, playerId, "inventory", 0)
 */
export function JICTreeCheck(error: string, ...tree: any[]) {
  let last = tree[0];

  for (let i = 1; i < tree.length; i++) {
    if (last == null) {
      Logger.error(`JIC TREE CHECKER: "${error}"
INCOMPLETE TREE.
Tree checked: ${tree.join(", ")}`);
      return false;
    }

    if (typeof last !== "object") {
      Logger.error(`JIC TREE CHECKER: "${error}"
TREE MEMBER IS NOT AN OBJECT
Tree checked: ${tree.join(", ")}`);
      return false;
    }

    last = last[tree[i]];
  }

  return last != null;
}