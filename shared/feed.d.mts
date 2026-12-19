import type { NewsEvent, IssueExplain } from '../src/types'
export function mergeEvents(events: NewsEvent[]): NewsEvent[]
export function sourceKey(raw?:string): string
export function issueSource(issue:IssueExplain): string
export function linkedEvent(issue:IssueExplain, events:NewsEvent[]): NewsEvent | undefined
