import { afterEach, describe, expect, it, vi } from 'vitest'
import { priorityScore, sortFindings } from './prioritize'
import type { Finding } from './types'

const finding = (overrides: Partial<Finding>): Finding => ({
  id: 'a',
  repositoryId: 'repo',
  repositoryName: 'owner/repo',
  category: 'documentation',
  severity: 'low',
  title: 'Example finding',
  summary: 'Evidence-backed summary',
  observedAt: '2026-10-10T12:00:00.000Z',
  rationale: 'A reason',
  recommendedAction: 'A next step',
  confidence: 'medium',
  evidence: [],
  ...overrides,
})

afterEach(() => vi.useRealTimers())

describe('finding priority', () => {
  it('ranks high severity above age and confidence bonuses', () => {
    vi.setSystemTime(new Date('2026-10-12T12:00:00.000Z'))
    const veryOldIssue = finding({
      category: 'issues',
      severity: 'low',
      confidence: 'high',
      lastActivityAt: '2026-08-01T00:00:00.000Z',
    })
    const currentHigh = finding({ id: 'b', severity: 'high', confidence: 'low' })
    expect(priorityScore(currentHigh)).toBeGreaterThan(priorityScore(veryOldIssue))
  })

  it('ages issue conversations without changing the evidence severity', () => {
    vi.setSystemTime(new Date('2026-10-12T12:00:00.000Z'))
    const fresh = finding({ category: 'issues', lastActivityAt: '2026-10-11T12:00:00.000Z' })
    const stale = finding({ category: 'issues', lastActivityAt: '2026-10-01T12:00:00.000Z' })
    expect(priorityScore(stale)).toBeGreaterThan(priorityScore(fresh))
    expect(stale.severity).toBe(fresh.severity)
  })

  it('sorts a copy and uses stable identifiers as a tie breaker', () => {
    const items = [finding({ id: 'z' }), finding({ id: 'b' }), finding({ id: 'a' })]
    const sorted = sortFindings(items)
    expect(items.map((item) => item.id)).toEqual(['z', 'b', 'a'])
    expect(sorted.map((item) => item.id)).toEqual(['a', 'b', 'z'])
  })
})
