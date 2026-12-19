import type { Lean } from '../types'
import { outlets } from '../../shared/outlets.mjs'
export { outletFromUrl } from '../../shared/outlets.mjs'

export type OutletLean = Lean | 'unknown'
export function leanOf(outlet: string): OutletLean {
  return outlets.get(outlet.trim()) ?? 'unknown'
}

export const OUTLETS_BY_LEAN: Record<Lean, string[]> = { prog: [], center: [], cons: [] }
for (const [name, lean] of outlets) OUTLETS_BY_LEAN[lean].push(name)
