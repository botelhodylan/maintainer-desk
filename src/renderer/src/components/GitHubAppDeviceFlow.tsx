import { Check, Clock3, Copy, ExternalLink, LockKeyhole, ShieldCheck } from 'lucide-react'
import type { GitHubAppDevicePrompt } from '../../../core/types'

export interface GitHubAppDeviceFlowProps {
  canRemember: boolean
  installUrl: string | null
  authorization: GitHubAppDevicePrompt | null
  remainingSeconds: number
  busy: boolean
  rememberMe: boolean
  error: string
  copied: boolean
  onRememberMeChange: (remember: boolean) => void
  onStart: () => void
  onCancel: () => void
  onOpenGitHub: () => void
  onOpenInstallation: () => void
  onCopyCode: () => void
  onUseToken: () => void
}

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}

export default function GitHubAppDeviceFlow({
  canRemember,
  installUrl,
  authorization,
  remainingSeconds,
  busy,
  rememberMe,
  error,
  copied,
  onRememberMeChange,
  onStart,
  onCancel,
  onOpenGitHub,
  onOpenInstallation,
  onCopyCode,
  onUseToken,
}: GitHubAppDeviceFlowProps) {
  return (
    <div className="github-app-device-flow">
      <p className="modal-intro">
        Maintainer Desk runs on this computer and connects directly to GitHub. Repository files and
        issue text are not uploaded to a Maintainer Desk server.
      </p>
      <div className="permission-box">
        <div className="permission-box__icon">
          <LockKeyhole size={17} />
        </div>
        <div>
          <strong>Read-only access to installed repositories</strong>
          <p>
            GitHub grants repository metadata, contents, Actions, issues and comments, pull
            requests, Dependabot, code scanning, secret-scanning alert metadata, and check runs. The
            app asks for no repository write access. Matched secret values are discarded and never
            shown or saved.
          </p>
        </div>
      </div>

      {installUrl && (
        <div className="device-install-note">
          <p>
            Install or review Maintainer Desk in GitHub first, and select only the repositories you
            want this app to inspect.
          </p>
          <button className="text-link" type="button" onClick={onOpenInstallation}>
            Review repository access <ExternalLink size={12} />
          </button>
        </div>
      )}

      {authorization ? (
        <div className="device-code-panel">
          <p className="device-code-instruction">Enter this one-time code on GitHub</p>
          <div className="device-code-row">
            <code className="device-code" aria-label={`Device code ${authorization.userCode}`}>
              {authorization.userCode}
            </code>
            <button
              className="button button--quiet device-copy-button"
              type="button"
              onClick={onCopyCode}
              aria-label={copied ? 'Device code copied' : 'Copy device code'}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? 'Copied' : 'Copy code'}
            </button>
          </div>
          <button
            className="button button--primary device-open-button"
            type="button"
            onClick={onOpenGitHub}
          >
            Open GitHub device login <ExternalLink size={14} />
          </button>
          <div className="device-waiting" role="status" aria-live="polite">
            <span className="device-waiting__dot" />
            <span>
              {remainingSeconds > 0
                ? 'Waiting for GitHub approval'
                : 'This code expired. Cancel and start again.'}
            </span>
            <span className="device-expiry">
              <Clock3 size={13} aria-hidden="true" />
              <span aria-label="Time remaining">{formatDuration(remainingSeconds)}</span>
            </span>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="text-link device-cancel" type="button" onClick={onCancel}>
            Cancel authorization
          </button>
        </div>
      ) : (
        <>
          <label className={`remember-control${canRemember ? '' : ' is-disabled'}`}>
            <input
              type="checkbox"
              checked={rememberMe}
              disabled={!canRemember || busy}
              onChange={(event) => onRememberMeChange(event.target.checked)}
            />
            <span className="remember-control__icon">
              <ShieldCheck size={16} />
            </span>
            <span>
              <strong>Remember me</strong>
              <small>
                {canRemember
                  ? 'Off by default. If enabled, GitHub credentials are kept in OS secure storage.'
                  : 'Unavailable because OS secure storage could not be confirmed.'}
              </small>
            </span>
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-footer">
            <button className="text-link" type="button" onClick={onUseToken} disabled={busy}>
              Use a fine-grained token instead
            </button>
            <button
              className="button button--primary"
              type="button"
              disabled={busy}
              onClick={onStart}
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : <LockKeyhole size={15} />}
              {busy ? 'Starting GitHub authorization…' : 'Connect with GitHub'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
