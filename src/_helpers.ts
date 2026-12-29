/** Returns `true` when the value is defined (including `null`). */
export function nundef(a: unknown){
  return typeof a !== "undefined"
}