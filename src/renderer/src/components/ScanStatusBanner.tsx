import { AlertTriangle, Clock3, WifiOff } from 'lucide-react'
import type { Finding } from '../../../core/types'
import { getScanFreshness } from '../utils/scanFreshness'

interface ScanStatusBannerProps {
  connected: boolean
  hasLocalRepositories: boolean
  lastScanAt: string | null
  findings: Finding[]
  scanning: boolean
  onReconnect: () => void
  onScan: () => void
  onReview: (finding: Finding) => void
}

function isOpen(finding: Finding): boolean {
  return finding.status !== 'dismissed' && finding.status !== 'resolved'
}

function pluralize(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? '' : 's'}`
}

export default function ScanStatusBanner({
  connected,
  hasLocalRepositories,
  lastScanAt,
  findings,
  scanning,
  onReconnect,
  onScan,
  onReview,
}: ScanStatusBannerProps) {
  const freshness = getScanFreshness(lastScanAt)
  const incompleteFindings = findings.filter((finding) => finding.coverageIssue && isOpen(finding))
  const affectedRepositoryCount = new Set(incompleteFindings.map((finding) => finding.repositoryId))
    .size
  const hasRateLimitedChecks = incompleteFindings.some(
    (finding) => finding.coverageIssue === 'rate-limited',
  )
  const hasLimitedEvidence = incompleteFindings.some(
    (finding) => finding.coverageIssue === 'limited',
  )
  const firstIncompleteFinding = incompleteFindings[0]

  return (
    <>
      {!connected && hasLocalRepositories && (
        <div className="cache-banner scan-offline-banner" role="status">
          <span className="cache-banner__dot" aria-hidden="true">
            <WifiOff size={12} />
          </span>
          <span className="scan-status-copy">
            <strong>Offline snapshot</strong>
            <span>
              {lastScanAt
                ? `Showing findings last scanned ${freshness.ageLabel}${freshness.stale ? '. They may be out of date.' : '.'}`
                : 'No scan results are saved on this device yet.'}
            </span>
          </span>
          <button className="text-link" type="button" onClick={onReconnect}>
            Reconnect
          </button>
        </div>
      )}

      {connected && freshness.stale && (
        <div className="scan-freshness-banner" role="status">
          <span className="scan-freshness-banner__icon" aria-hidden="true">
            <Clock3 size={15} />
          </span>
          <span className="scan-status-copy">
            <strong>Last scan was {freshness.ageLabel}</strong>
            <span>Repository status may have changed since then.</span>
          </span>
          <button className="text-link" type="button" disabled={scanning} onClick={onScan}>
            {scanning ? 'Scanning…' : 'Scan again'}
          </button>
        </div>
      )}

      {incompleteFindings.length > 0 && (
        <div
          className={`scan-coverage-banner${hasRateLimitedChecks ? ' is-rate-limited' : hasLimitedEvidence ? ' is-limited' : ''}`}
          role="status"
          aria-label="Scan coverage status"
        >
          <span className="scan-coverage-banner__icon" aria-hidden="true">
            <AlertTriangle size={16} />
          </span>
          <span className="scan-status-copy">
            <strong>Some results are incomplete</strong>
            <span>
              {pluralize(incompleteFindings.length, 'check')} across{' '}
              {pluralize(affectedRepositoryCount, 'repository')} could not be fully verified.
            </span>
            <span>
              {hasRateLimitedChecks
                ? connected
                  ? 'GitHub rate-limited some requests. Wait for the cooldown before scanning again.'
                  : 'GitHub rate-limited some requests. Reconnect after the cooldown to scan again.'
                : hasLimitedEvidence
                  ? 'Some workflow evidence could not be analyzed. Review the affected findings manually.'
                  : 'Check each status finding for missing permissions or connectivity.'}
            </span>
          </span>
          {firstIncompleteFinding && (
            <button
              className="text-link"
              type="button"
              onClick={() => onReview(firstIncompleteFinding)}
            >
              Review checks
            </button>
          )}
        </div>
      )}
    </>
  )
}
