import type { Finding, Severity } from './types'

const severityWeight: Record<Severity, number> = {
  critical: 100,
  high: 80,
  medium: 60,
  low: 40,
  info: 20,
}

const confidenceWeight = {
  high: 6,
  medium: 3,
  low: 0,
} as const

export function priorityScore(finding: Finding): number {
  const age = finding.lastActivityAt ?? finding.observedAt
  const daysOpen = Math.max(0, (Date.now() - Date.parse(age)) / 86_400_000)
  const ageWeight = finding.category === 'issues' ? Math.min(12, Math.floor(daysOpen / 3)) : 0

  return severityWeight[finding.severity] + confidenceWeight[finding.confidence] + ageWeight
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((left, right) => {
    const scoreDifference = priorityScore(right) - priorityScore(left)
    if (scoreDifference !== 0) return scoreDifference

    const timeDifference = Date.parse(right.observedAt) - Date.parse(left.observedAt)
    if (timeDifference !== 0) return timeDifference

    return left.id.localeCompare(right.id)
  })
}
