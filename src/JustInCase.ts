import { Logger } from "./Logger";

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