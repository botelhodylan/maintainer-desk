import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ExternalLink,
  GitBranch,
  LockKeyhole,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import type { GitHubAccount, Repository } from '../../../core/types'
import { useModalFocus } from '../hooks/useModalFocus'
import GitHubAppDeviceFlow from './GitHubAppDeviceFlow'

interface ConnectionDialogProps {
  canRemember: boolean
  githubAppAuthAvailable: boolean
  githubAppInstallUrl: string | null
  initialSelection: string[]
  onClose: () => void
  onConnected: (repositories: Repository[], account: GitHubAccount | null) => Promise<void>
}

export default function ConnectionDialog({
  canRemember,
  githubAppAuthAvailable,
  githubAppInstallUrl,
  initialSelection,
  onClose,
  onConnected,
}: ConnectionDialogProps) {
  const [step, setStep] = useState<'token' | 'repositories'>('token')
  const [authMode, setAuthMode] = useState<'app' | 'token'>(
    githubAppAuthAvailable ? 'app' : 'token',
  )
  const [token, setToken] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [repositories, setRepositories] = useState<Repository[]>([])
  const [account, setAccount] = useState<GitHubAccount | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelection)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [deviceAuthorization, setDeviceAuthorization] = useState<{
    flowId: string
    userCode: string
    verificationUri: string
    expiresAt: number
  } | null>(null)
  const [deviceNow, setDeviceNow] = useState(0)
  const [deviceCodeCopied, setDeviceCodeCopied] = useState(false)
  const deviceFlowId = useRef<string | null>(null)
  const deviceFlowGeneration = useRef(0)
  const dialogRef = useRef<HTMLElement>(null)
  useModalFocus(dialogRef, onClose, !busy)

  useEffect(() => {
    if (!deviceAuthorization) return
    const timer = window.setInterval(() => setDeviceNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [deviceAuthorization])

  const deviceSecondsRemaining = deviceAuthorization
    ? Math.max(0, Math.ceil((deviceAuthorization.expiresAt - deviceNow) / 1000))
    : 0

  const filteredRepositories = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return repositories
    return repositories.filter((repository) =>
      `${repository.owner}/${repository.name}`.toLowerCase().includes(query),
    )
  }, [repositories, search])

  async function connect() {
    setError('')
    setBusy(true)
    try {
      const result = await window.maintainerDesk.connect({ token, rememberMe })
      setToken('')
      if (!result.ok) {
        setError(result.error)
        return
      }
      setRepositories(result.repositories)
      setAccount(result.account)
      setSelectedIds(
        initialSelection.filter((id) =>
          result.repositories.some((repository) => repository.id === id),
        ),
      )
      setStep('repositories')
    } catch {
      setError('Could not reach the local connection handler. Restart the app and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function connectWithGitHubApp() {
    const generation = ++deviceFlowGeneration.current
    setError('')
    setDeviceCodeCopied(false)
    setBusy(true)
    try {
      const started = await window.maintainerDesk.startGitHubAppDeviceFlow()
      if (generation !== deviceFlowGeneration.current) return
      if (!started.ok) {
        setError(started.error)
        return
      }
      deviceFlowId.current = started.authorization.flowId
      setDeviceNow(Date.now())
      setDeviceAuthorization(started.authorization)

      const result = await window.maintainerDesk.completeGitHubAppDeviceFlow({
        flowId: started.authorization.flowId,
        rememberMe,
      })
      if (generation !== deviceFlowGeneration.current) return
      if (!result.ok) {
        setError(result.error)
        setDeviceAuthorization(null)
        deviceFlowId.current = null
        return
      }
      setRepositories(result.repositories)
      setAccount(result.account)
      setSelectedIds(
        initialSelection.filter((id) =>
          result.repositories.some((repository) => repository.id === id),
        ),
      )
      setDeviceAuthorization(null)
      deviceFlowId.current = null
      setStep('repositories')
    } catch {
      if (generation === deviceFlowGeneration.current) {
        setError('Could not reach GitHub authorization. Check your connection and try again.')
        setDeviceAuthorization(null)
        deviceFlowId.current = null
      }
    } finally {
      if (generation === deviceFlowGeneration.current) setBusy(false)
    }
  }

  async function cancelGitHubAppAuthorization() {
    deviceFlowGeneration.current += 1
    const currentFlowId = deviceFlowId.current
    deviceFlowId.current = null
    setDeviceAuthorization(null)
    setBusy(false)
    setError('')
    if (currentFlowId) {
      try {
        await window.maintainerDesk.cancelGitHubAppDeviceFlow(currentFlowId)
      } catch {
        // The main process also cancels outstanding device flows when the window closes.
      }
    }
  }

  async function openGitHubDeviceLogin() {
    if (!deviceAuthorization) return
    const opened = await window.maintainerDesk.openExternal(deviceAuthorization.verificationUri)
    if (!opened) setError('Could not open GitHub. Visit github.com/login/device in your browser.')
  }

  async function openGitHubAppInstallation() {
    if (!githubAppInstallUrl) return
    const opened = await window.maintainerDesk.openExternal(githubAppInstallUrl)
    if (!opened)
      setError(
        'Could not open GitHub app settings. Open your GitHub app installation page in a browser.',
      )
  }

  async function copyDeviceCode() {
    if (!deviceAuthorization) return
    try {
      await navigator.clipboard.writeText(deviceAuthorization.userCode)
      setDeviceCodeCopied(true)
    } catch {
      setError('Could not copy the code. Select it and copy it manually.')
    }
  }

  function toggleRepository(id: string) {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((currentId) => currentId !== id)
        : current.length < 25
          ? [...current, id]
          : current,
    )
  }

  async function saveSelection() {
    setBusy(true)
    setError('')
    try {
      await window.maintainerDesk.selectRepositories(selectedIds)
      await onConnected(repositories, account)
      onClose()
    } catch {
      setError('Could not save your repository selection. Try again.')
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
        className={`modal connection-modal${step === 'repositories' ? ' connection-modal--repos' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connection-title"
      >
        <div className="modal-header">
          <div className="modal-heading-icon">
            <GitBranch size={20} />
          </div>
          <div className="modal-title-copy">
            <span className="eyebrow">GITHUB CONNECTION</span>
            <h2 id="connection-title">
              {step === 'token' ? 'Connect with read-only access' : 'Choose repositories'}
            </h2>
          </div>
          {step === 'repositories' && account && (
            <span className="connected-user">@{account.login}</span>
          )}
          <button
            className="icon-button"
            type="button"
            aria-label="Close connection dialog"
            disabled={busy}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        {step === 'token' ? (
          authMode === 'app' && githubAppAuthAvailable ? (
            <GitHubAppDeviceFlow
              canRemember={canRemember}
              installUrl={githubAppInstallUrl}
              authorization={deviceAuthorization}
              remainingSeconds={deviceSecondsRemaining}
              busy={busy}
              rememberMe={rememberMe}
              error={error}
              copied={deviceCodeCopied}
              onRememberMeChange={setRememberMe}
              onStart={() => void connectWithGitHubApp()}
              onCancel={() => void cancelGitHubAppAuthorization()}
              onOpenGitHub={() => void openGitHubDeviceLogin()}
              onOpenInstallation={() => void openGitHubAppInstallation()}
              onCopyCode={() => void copyDeviceCode()}
              onUseToken={() => {
                setError('')
                setAuthMode('token')
              }}
            />
          ) : (
            <>
              <p className="modal-intro">
                Maintainer Desk connects directly to GitHub from this device. It has no hosted
                account or repository upload service.
              </p>
              {githubAppAuthAvailable && (
                <div className="connection-method-note">
                  <span>Prefer the GitHub authorization screen?</span>
                  <button
                    className="text-link"
                    type="button"
                    onClick={() => {
                      setError('')
                      setAuthMode('app')
                    }}
                  >
                    Connect with GitHub App
                  </button>
                </div>
              )}
              <div className="permission-box">
                <div className="permission-box__icon">
                  <LockKeyhole size={17} />
                </div>
                <div>
                  <strong>Fine-grained personal access token</strong>
                  <p>
                    Select only the repositories you want to inspect. Grant read-only access to
                    Contents, Actions, Issues, Pull requests, Dependabot alerts, and Code scanning
                    alerts. Metadata is included automatically. If GitHub’s token form offers
                    Checks: read, grant it for check-run findings; if it does not, continue without
                    it and Maintainer Desk will label check-run coverage unavailable. Do not widen
                    access to work around it.
                  </p>
                  <p>
                    Optional: Secret scanning alerts: read (repository administrator required).
                    GitHub may not return alerts for public or unconfigured repositories. Its
                    response can contain matched secret values; Maintainer Desk discards them before
                    building findings and never shows or saves them.
                  </p>
                </div>
              </div>
              <label className="field-label" htmlFor="github-token">
                Personal access token
              </label>
              <input
                id="github-token"
                className="text-field token-field"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={token}
                onChange={(event) => setToken(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && token.trim()) void connect()
                }}
                placeholder="github_pat_…"
              />
              <div className="field-help">
                <span>Your token stays in the app process and is sent only to GitHub.</span>
                <button
                  className="text-link"
                  type="button"
                  onClick={() =>
                    void window.maintainerDesk.openExternal(
                      'https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens',
                    )
                  }
                >
                  Permission guide <ExternalLink size={12} />
                </button>
              </div>
              <label className={`remember-control${canRemember ? '' : ' is-disabled'}`}>
                <input
                  type="checkbox"
                  checked={rememberMe}
                  disabled={!canRemember}
                  onChange={(event) => setRememberMe(event.target.checked)}
                />
                <span className="remember-control__icon">
                  <ShieldCheck size={16} />
                </span>
                <span>
                  <strong>Remember me</strong>
                  <small>
                    {canRemember
                      ? 'Store the token with your operating system’s secure credential storage.'
                      : 'Unavailable because secure credential storage could not be confirmed.'}
                  </small>
                </span>
              </label>
              <p className="privacy-copy">
                Findings stay on this computer. Matched secret values are never shown or saved. You
                can disconnect and clear the local cache in Settings.
              </p>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <div className="modal-footer">
                <button className="button button--quiet" type="button" onClick={onClose}>
                  Cancel
                </button>
                <button
                  className="button button--primary"
                  type="button"
                  disabled={busy || token.trim().length < 20}
                  onClick={() => void connect()}
                >
                  {busy ? (
                    <span className="spinner" aria-hidden="true" />
                  ) : (
                    <LockKeyhole size={15} />
                  )}
                  {busy ? 'Connecting…' : 'Connect and list repositories'}
                </button>
              </div>
            </>
          )
        ) : (
          <>
            <div className="repo-picker-toolbar">
              <p>Choose up to 25 repositories to include in scans. You can change this later.</p>
              <button
                className="text-link"
                type="button"
                onClick={() =>
                  setSelectedIds(repositories.slice(0, 25).map((repository) => repository.id))
                }
              >
                Select first 25
              </button>
            </div>
            <label className="search-field">
              <Search size={15} />
              <span className="sr-only">Filter repositories</span>
              <input
                autoFocus
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filter by owner or repository"
              />
            </label>
            <div
              className="repo-picker-list"
              role="group"
              aria-label="Repositories available to Maintainer Desk"
            >
              {filteredRepositories.length ? (
                filteredRepositories.map((repository) => {
                  const checked = selectedIds.includes(repository.id)
                  const disabled = !checked && selectedIds.length >= 25
                  return (
                    <label
                      className={`repo-picker-row${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}`}
                      key={repository.id}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleRepository(repository.id)}
                      />
                      <span className="repo-picker-row__copy">
                        <strong>
                          {repository.owner}/{repository.name}
                        </strong>
                        <small>
                          {repository.description || 'No description'}
                          {repository.private && (
                            <span className="private-label">
                              <LockKeyhole size={11} />
                              Private
                            </span>
                          )}
                        </small>
                      </span>
                      {checked && <Check className="repo-check" size={16} />}
                    </label>
                  )
                })
              ) : (
                <div className="repo-picker-empty">
                  {repositories.length
                    ? 'No repositories match that filter.'
                    : 'This token can’t access any repositories. Check its repository selection and Metadata permission.'}
                </div>
              )}
            </div>
            <div className="repo-picker-footer">
              <span>{selectedIds.length} selected · read only</span>
              <div>
                <button
                  className="button button--quiet"
                  type="button"
                  onClick={() => setStep('token')}
                >
                  <ArrowLeft size={14} />
                  Back
                </button>
                <button
                  className="button button--primary"
                  type="button"
                  disabled={busy || selectedIds.length === 0}
                  onClick={() => void saveSelection()}
                >
                  {busy ? 'Saving…' : 'Save selection'}
                  <Check size={15} />
                </button>
              </div>
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  )
}
