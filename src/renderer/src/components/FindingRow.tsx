import {
  AlertTriangle,
  BookOpenText,
  Bug,
  CircleCheckBig,
  GitPullRequestArrow,
  ShieldAlert,
  Workflow,
} from 'lucide-react'
import type { Finding, FindingCategory } from '../../../core/types'

const categoryIcons: Record<FindingCategory, typeof ShieldAlert> = {
  security: ShieldAlert,
  dependencies: Bug,
  workflows: Workflow,
  documentation: BookOpenText,
  issues: GitPullRequestArrow,
  quality: CircleCheckBig,
}

function timeAgo(value: string, now?: number): string {
  const currentTime = now ?? Date.now()
  const minutes = Math.max(0, Math.floor((currentTime - Date.parse(value)) / 60_000))
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ago`
  return `${Math.floor(minutes / (24 * 60))}d ago`
}

export interface FindingRowProps {
  finding: Finding
  selected: boolean
  onSelect: (findingId: string) => void
  now?: number
}

export default function FindingRow({ finding, selected, onSelect, now }: FindingRowProps) {
  const Icon = categoryIcons[finding.category]
  const coverageLabel =
    finding.coverageIssue === 'rate-limited'
      ? 'Rate limited'
      : finding.coverageIssue === 'limited'
        ? 'Limited evidence'
        : finding.coverageIssue === 'unavailable'
          ? 'Unavailable'
          : null
  return (
    <button
      className={`finding-row${selected ? ' is-selected' : ''}`}
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(finding.id)}
    >
      <span className={`finding-row__severity severity-${finding.severity}`} aria-hidden="true">
        <Icon size={17} strokeWidth={1.8} />
      </span>
      <span className="finding-row__content">
        <span className="finding-row__title-line">
          <span className="finding-row__title">{finding.title}</span>
          {finding.fixPreview && <span className="fix-badge">FIX</span>}
          {coverageLabel && <span className="coverage-badge">{coverageLabel}</span>}
        </span>
        <span className="finding-row__summary">{finding.summary}</span>
        <span className="finding-row__meta">
          <span>{finding.repositoryName}</span>
          <span className="meta-dot" aria-hidden="true">
            ·
          </span>
          <span>{timeAgo(finding.lastActivityAt ?? finding.observedAt, now)}</span>
          <span className={`severity-word severity-word-${finding.severity}`}>
            <AlertTriangle size={11} aria-hidden="true" />
            {finding.severity}
          </span>
        </span>
      </span>
    </button>
  )
}
