import { useRef, useState } from 'react'
import { ArrowUpRight, GitPullRequest, LockKeyhole, X } from 'lucide-react'
import type { Finding, PullRequestResult } from '../../../core/types'
import { useModalFocus } from '../hooks/useModalFocus'

interface PullRequestDialogProps {
  finding: Finding
  onClose: () => void
}

export default function PullRequestDialog({ finding, onClose }: PullRequestDialogProps) {
  const [token, setToken] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<PullRequestResult | null>(null)
  const dialogRef = useRef<HTMLElement>(null)
  useModalFocus(dialogRef, onClose, !busy)

  async function createPullRequest() {
    setBusy(true)
    setResult(null)
    try {
      const response = await window.maintainerDesk.createPullRequest({
        findingId: finding.id,
        token,
        confirmed,
      })
      setToken('')
      setResult(response)
    } catch {
      setToken('')
      setResult({ ok: false, error: 'Could not reach the local GitHub connection. Try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className="modal pr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pr-dialog-title"
      >
        <div className="modal-header">
          <div className="modal-heading-icon modal-heading-icon--write">
            <GitPullRequest size={20} />
          </div>
          <div className="modal-title-copy">
            <span className="eyebrow">EXPLICIT GITHUB WRITE</span>
            <h2 id="pr-dialog-title">Open a pull request</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close pull request dialog"
            disabled={busy}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        {result?.ok ? (
          <div className="pr-success" role="status">
            <span className="success-mark">✓</span>
            <h3>Pull request opened</h3>
            <p>
              Branch <code>{result.branch}</code> was created with the reviewed file.
            </p>
            <button
              className="button button--primary"
              type="button"
              onClick={() => void window.maintainerDesk.openExternal(result.url)}
            >
              View pull request <ArrowUpRight size={15} />
            </button>
          </div>
        ) : (
          <>
            <div className="permission-box permission-box--write">
              <div className="permission-box__icon">
                <LockKeyhole size={17} />
              </div>
              <div>
                <strong>Use a separate one-time token</strong>
                <p>
                  For only this selected repository, grant Contents and Pull requests read and
                  write. This token is used for this request and never saved.
                </p>
              </div>
            </div>
            <label className="field-label" htmlFor="pr-token">
              Write-enabled personal access token
            </label>
            <input
              id="pr-token"
              className="text-field token-field"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="github_pat_…"
            />
            <div className="pr-target">
              <span>Target</span>
              <strong>{finding.repositoryName}</strong>
              <code>{finding.fixPreview?.filePath}</code>
            </div>
            <label className="confirm-write">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>
                I reviewed the local diff and authorize Maintainer Desk to create a branch and pull
                request for this repository.
              </span>
            </label>
            {result && !result.ok && (
              <p className="form-error" role="alert">
                {result.error}
              </p>
            )}
            <div className="modal-footer">
              <button
                className="button button--quiet"
                type="button"
                disabled={busy}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                className="button button--write"
                type="button"
                disabled={busy || !confirmed || token.trim().length < 20}
                onClick={() => void createPullRequest()}
              >
                {busy ? (
                  <span className="spinner" aria-hidden="true" />
                ) : (
                  <GitPullRequest size={15} />
                )}
                {busy ? 'Creating…' : 'Create branch and pull request'}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
