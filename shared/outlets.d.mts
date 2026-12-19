import type { Lean } from '../src/types'
export const outlets: ReadonlyMap<string, Lean>
export function outletFromUrl(url: string): {name: string; lean: Lean} | null
