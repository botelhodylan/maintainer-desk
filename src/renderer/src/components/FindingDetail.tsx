import { ArrowUpRight, Clock3, FileCode2, ShieldCheck, Sparkles } from 'lucide-react'
import { categoryLabels, severityLabels } from '../../../core/labels'
import type { Finding } from '../../../core/types'

interface FindingDetailProps {
  finding: Finding | null
  demo: boolean
  onOpenSource: (url: string) => void
  onPreviewFix: () => void
  onCreatePullRequest: () => void
}

export default function FindingDetail({
  finding,
  demo,
  onOpenSource,
  onPreviewFix,
  onCreatePullRequest,
}: FindingDetailProps) {
  if (!finding) {
    return (
      <section className="detail-panel detail-panel--empty" aria-label="Finding details">
        <div className="empty-detail-icon">
          <ShieldCheck size={22} />
        </div>
        <h2>Nothing needs review</h2>
        <p>When a scan finds an actionable signal, its evidence and next step will appear here.</p>
      </section>
    )
  }

  return (
    <section className="detail-panel" aria-label="Finding details">
      <div className="detail-panel__topline">
        <span className="eyebrow">FINDING DETAILS</span>
        <span className={`severity-pill severity-pill-${finding.severity}`}>
          {severityLabels[finding.severity]}
        </span>
      </div>
      <p className="detail-repository">{finding.repositoryName}</p>
      <h2>{finding.title}</h2>
      <p className="detail-summary">{finding.summary}</p>
      {finding.coverageIssue && (
        <p className={`coverage-detail coverage-detail--${finding.coverageIssue}`} role="status">
          <strong>Scan coverage is incomplete.</strong>{' '}
          {finding.coverageIssue === 'rate-limited'
            ? 'GitHub rate-limited this request. Wait for the cooldown, then scan again.'
            : finding.coverageIssue === 'limited'
              ? 'Some repository evidence could not be fully analyzed. Review it manually.'
              : 'This result could not be read. Check repository permissions or connectivity, then scan again.'}
        </p>
      )}

      <div className="detail-facts">
        <div>
          <span>Area</span>
          <strong>{categoryLabels[finding.category]}</strong>
        </div>
        <div>
          <span>Confidence</span>
          <strong>{finding.confidence}</strong>
        </div>
        <div>
          <span>Last activity</span>
          <strong>
            <Clock3 size={13} />
            {new Date(finding.lastActivityAt ?? finding.observedAt).toLocaleString()}
          </strong>
        </div>
      </div>

      <div className="detail-section">
        <div className="detail-section__heading">
          <span className="section-marker" />
          Why it surfaced
        </div>
        <p>{finding.rationale}</p>
      </div>

      <div className="detail-section">
        <div className="detail-section__heading">
          <FileCode2 size={15} />
          Evidence
        </div>
        <ul className="evidence-list">
          {finding.evidence.map((item, index) => (
            <li className="evidence-item" key={`${item.label}-${index}`}>
              <div className="evidence-item__copy">
                <strong>{item.label}</strong>
                <span>{item.detail}</span>
                {item.filePath && <code>{item.filePath}</code>}
              </div>
              {item.sourceUrl && (
                <button
                  className="icon-button evidence-open"
                  type="button"
                  aria-label={`Open ${item.label} in GitHub`}
                  onClick={() => onOpenSource(item.sourceUrl!)}
                >
                  <ArrowUpRight size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="recommended-action">
        <div className="recommended-action__icon">
          <Sparkles size={15} />
        </div>
        <div>
          <span className="eyebrow">SUGGESTED NEXT STEP</span>
          <p>{finding.recommendedAction}</p>
        </div>
      </div>

      <div className="detail-actions">
        {finding.fixPreview && (
          <button className="button button--primary" type="button" onClick={onPreviewFix}>
            <FileCode2 size={15} />
            Review local fix
          </button>
        )}
        {finding.sourceUrl && (
          <button
            className="button button--quiet"
            type="button"
            onClick={() => onOpenSource(finding.sourceUrl!)}
          >
            Open in GitHub <ArrowUpRight size={14} />
          </button>
        )}
      </div>
      {finding.fixPreview && !demo && (
        <button className="button button--write" type="button" onClick={onCreatePullRequest}>
          Review and open a pull request
        </button>
      )}
      {finding.fixPreview && demo && (
        <p className="demo-note">
          Connect a repository to request a real pull request. This sample stays in demo mode.
        </p>
      )}
    </section>
  )
}
