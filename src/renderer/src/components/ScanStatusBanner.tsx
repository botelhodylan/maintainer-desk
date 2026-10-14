import { AlertTriangle, Clock3, LockKeyhole, WifiOff } from 'lucide-react'
import { categoryLabels } from '../../../core/labels'
import type { Finding, RememberedTokenIssue, SnapshotStorageStatus } from '../../../core/types'
import { getScanFreshness } from '../utils/scanFreshness'

interface ScanStatusBannerProps {
  connected: boolean
  hasLocalRepositories: boolean
  lastScanAt: string | null
  findings: Finding[]
  scanning: boolean
  snapshotStorage: SnapshotStorageStatus
  rememberedTokenIssue: RememberedTokenIssue | null
  onReconnect: () => void
  onScan: () => void
  onReview: (finding: Finding) => void
  onOpenSettings: () => void
}

const storageMessages: Partial<
  Record<SnapshotStorageStatus, { title: string; detail: string; tone: string }>
> = {
  'session-only': {
    title: 'New snapshot updates are session-only',
    detail:
      'OS secure storage is unavailable or could not be confirmed, so Maintainer Desk could not safely save the latest scan. Current changes stay in memory for this session; any older snapshot stays on disk.',
    tone: 'is-limited',
  },
  'legacy-plaintext': {
    title: 'An existing local snapshot is not encrypted',
    detail:
      'The old snapshot was preserved because an encrypted replacement could not be saved. Restore OS secure storage and restart Maintainer Desk to migrate it, or clear local data.',
    tone: 'is-warning',
  },
  locked: {
    title: 'The encrypted local snapshot could not be opened',
    detail:
      'It remains on this device. Restore access to the OS secure store and restart Maintainer Desk; no snapshot data was deleted.',
    tone: 'is-warning',
  },
  unreadable: {
    title: 'The local snapshot could not be read',
    detail: 'It remains on this device. Open Settings to clear it or restore a readable copy.',
    tone: 'is-warning',
  },
}

const rememberedTokenMessages: Record<RememberedTokenIssue, { title: string; detail: string }> = {
  'secure-storage-unavailable': {
    title: 'Your remembered GitHub token is locked',
    detail:
      'Unlock your operating system’s credential store and restart to restore this token, or reconnect from Settings for this session. Your saved token and offline snapshot remain on this device.',
  },
  unreadable: {
    title: 'Your remembered GitHub token could not be opened',
    detail:
      'Reconnect with an active token to replace it, or clear local data in Settings. Your offline snapshot remains available.',
  },
  'needs-reconnect': {
    title: 'Reconnect to GitHub',
    detail:
      'Maintainer Desk could not verify the saved token. Check your network or reconnect with an active token; your offline snapshot remains available.',
  },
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
  snapshotStorage,
  rememberedTokenIssue,
  onReconnect,
  onScan,
  onReview,
  onOpenSettings,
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
  const storageMessage = storageMessages[snapshotStorage]
  const tokenMessage = rememberedTokenIssue ? rememberedTokenMessages[rememberedTokenIssue] : null

  return (
    <>
      {storageMessage && (
        <div
          className={`scan-storage-banner ${storageMessage.tone}`}
          role="status"
          aria-label="Local snapshot storage status"
        >
          <span className="scan-storage-banner__icon" aria-hidden="true">
            <LockKeyhole size={15} />
          </span>
          <span className="scan-status-copy">
            <strong>{storageMessage.title}</strong>
            <span>{storageMessage.detail}</span>
          </span>
          <button className="text-link" type="button" onClick={onOpenSettings}>
            Open Settings
          </button>
        </div>
      )}

      {tokenMessage && (
        <div
          className="scan-storage-banner is-warning"
          role="status"
          aria-label="Remembered GitHub token status"
        >
          <span className="scan-storage-banner__icon" aria-hidden="true">
            {rememberedTokenIssue === 'secure-storage-unavailable' ? (
              <LockKeyhole size={15} />
            ) : (
              <AlertTriangle size={15} />
            )}
          </span>
          <span className="scan-status-copy">
            <strong>{tokenMessage.title}</strong>
            <span>{tokenMessage.detail}</span>
          </span>
          {rememberedTokenIssue !== 'secure-storage-unavailable' && (
            <button className="text-link" type="button" onClick={onReconnect}>
              Reconnect GitHub
            </button>
          )}
          {rememberedTokenIssue === 'secure-storage-unavailable' && (
            <button className="text-link" type="button" onClick={onOpenSettings}>
              Open Settings
            </button>
          )}
        </div>
      )}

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
                  ? 'The scan reached a data limit. Review affected findings to see what may be missing.'
                  : 'Check each status finding for missing permissions or connectivity.'}
            </span>
          </span>
          {firstIncompleteFinding && (
            <button
              className="text-link"
              type="button"
              onClick={() => onReview(firstIncompleteFinding)}
            >
              Review {categoryLabels[firstIncompleteFinding.category].toLowerCase()}
            </button>
          )}
        </div>
      )}
    </>
  )
}
