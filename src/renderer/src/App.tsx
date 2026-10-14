import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  ArrowDownUp,
  ArrowUpRight,
  BookOpenText,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  GitBranch,
  GitPullRequest,
  LayoutDashboard,
  ListFilter,
  LockKeyhole,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  FolderCheck,
  Workflow,
  X,
} from 'lucide-react'
import { categoryLabels } from '../../core/labels'
import type { AppState, Finding, FindingCategory, Repository } from '../../core/types'
import { sortFindings } from '../../core/prioritize'
import { demoFindings, demoRepositories } from './data/demoFindings'
import ConnectionDialog from './components/ConnectionDialog'
import FindingDetail from './components/FindingDetail'
import FindingRow from './components/FindingRow'
import FixPreviewDialog from './components/FixPreviewDialog'
import PullRequestDialog from './components/PullRequestDialog'
import ScanStatusBanner from './components/ScanStatusBanner'
import DependencyRegistrySetting from './components/DependencyRegistrySetting'
import { getScanFreshness } from './utils/scanFreshness'

type Route = 'queue' | 'repositories' | 'settings'
type CategoryFilter = 'all' | FindingCategory

const categories: CategoryFilter[] = [
  'all',
  'security',
  'workflows',
  'issues',
  'documentation',
  'quality',
  'dependencies',
]

function isOpenFinding(finding: Finding): boolean {
  return finding.status !== 'dismissed' && finding.status !== 'resolved'
}

function initials(repository: Repository): string {
  return repository.name.slice(0, 2).toUpperCase()
}

function EmptyQueue({ connected, onConnect }: { connected: boolean; onConnect: () => void }) {
  return (
    <div className="queue-empty" role="status">
      <span className="empty-detail-icon">
        <ShieldCheck size={21} />
      </span>
      <h3>{connected ? 'No open findings in this view' : 'Your queue is ready'}</h3>
      <p>
        {connected
          ? 'Try another filter or scan again when the repository changes.'
          : 'Explore sample data or connect GitHub to build your own action queue.'}
      </p>
      {!connected && (
        <button className="button button--primary" type="button" onClick={onConnect}>
          <GitBranch size={15} />
          Connect GitHub
        </button>
      )}
    </div>
  )
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null)
  const [route, setRoute] = useState<Route>('queue')
  const [filter, setFilter] = useState<CategoryFilter>('all')
  const [repositoryFilter, setRepositoryFilter] = useState<string | 'all'>('all')
  const [search, setSearch] = useState('')
  const [selectedFindingId, setSelectedFindingId] = useState('')
  const [connectOpen, setConnectOpen] = useState(false)
  const [fixOpen, setFixOpen] = useState(false)
  const [prOpen, setPrOpen] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [showRepoSelection, setShowRepoSelection] = useState(false)

  async function refreshState() {
    const next = await window.maintainerDesk.getState()
    setState(next)
    return next
  }

  useEffect(() => {
    let mounted = true
    window.maintainerDesk
      .getState()
      .then((next) => {
        if (mounted) setState(next)
      })
      .catch(() => {
        if (mounted)
          setNotice('The local app bridge did not load. Restart Maintainer Desk to reconnect it.')
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 5200)
    return () => window.clearTimeout(timeout)
  }, [notice])

  const snapshot = state?.snapshot
  const demo = Boolean(
    state &&
    !state.connected &&
    state.snapshot.repositories.length === 0 &&
    state.snapshot.findings.length === 0,
  )
  const repositories = demo ? demoRepositories : (snapshot?.repositories ?? [])
  const findings = useMemo(
    () => (demo ? demoFindings : (snapshot?.findings ?? [])),
    [demo, snapshot?.findings],
  )
  const selectedRepositoryIds = snapshot?.selectedRepositoryIds ?? []
  const sortedFindings = useMemo(() => sortFindings(findings.filter(isOpenFinding)), [findings])
  const matchingFindings = useMemo(() => {
    const query = search.trim().toLowerCase()
    return sortedFindings.filter((finding) => {
      const matchesCategory = filter === 'all' || finding.category === filter
      const matchesRepository =
        repositoryFilter === 'all' || finding.repositoryId === repositoryFilter
      const matchesQuery =
        !query ||
        `${finding.title} ${finding.summary} ${finding.repositoryName}`
          .toLowerCase()
          .includes(query)
      return matchesCategory && matchesRepository && matchesQuery
    })
  }, [sortedFindings, filter, repositoryFilter, search])
  const activeFinding =
    matchingFindings.find((finding) => finding.id === selectedFindingId) ??
    matchingFindings[0] ??
    null
  const urgentCount = findings.filter(
    (finding) => ['critical', 'high'].includes(finding.severity) && isOpenFinding(finding),
  ).length
  const securityCount = findings.filter(
    (finding) => finding.category === 'security' && isOpenFinding(finding),
  ).length
  const issueCount = findings.filter(
    (finding) => finding.category === 'issues' && isOpenFinding(finding),
  ).length
  const failingCount = findings.filter(
    (finding) => finding.category === 'workflows' && isOpenFinding(finding),
  ).length
  const scanFreshness = getScanFreshness(snapshot?.lastScanAt ?? null)

  async function handleScan() {
    if (!state?.connected || scanning) return
    setScanning(true)
    setNotice('Scanning selected repositories…')
    try {
      const result = await window.maintainerDesk.scan()
      if (!result.ok) {
        setNotice(result.error ?? 'The scan could not start.')
        return
      }
      await refreshState()
      setSelectedFindingId(result.findings[0]?.id ?? '')
      setNotice(
        `Scanned ${result.scannedRepositoryIds.length} ${result.scannedRepositoryIds.length === 1 ? 'repository' : 'repositories'} · ${result.findings.length} findings`,
      )
    } catch {
      setNotice('The scan could not finish. Check the connection and try again.')
    } finally {
      setScanning(false)
    }
  }

  async function toggleScanRepository(repositoryId: string) {
    if (!state?.connected) {
      setNotice('Connect GitHub before changing the live scan selection.')
      return
    }
    const next = selectedRepositoryIds.includes(repositoryId)
      ? selectedRepositoryIds.filter((id) => id !== repositoryId)
      : selectedRepositoryIds.length < 25
        ? [...selectedRepositoryIds, repositoryId]
        : selectedRepositoryIds
    if (
      next.length === selectedRepositoryIds.length &&
      !selectedRepositoryIds.includes(repositoryId)
    ) {
      setNotice('A scan can include up to 25 repositories.')
      return
    }
    await window.maintainerDesk.selectRepositories(next)
    await refreshState()
  }

  async function handleDisconnect() {
    await window.maintainerDesk.disconnect()
    const next = await refreshState()
    setRepositoryFilter('all')
    setNotice(
      next.snapshot.findings.length
        ? 'Disconnected. Your local snapshot remains available in Settings.'
        : 'Disconnected from GitHub.',
    )
  }

  async function handleClearData() {
    if (
      !window.confirm(
        'Clear the saved repository list, findings, selection, and remembered token from this device?',
      )
    )
      return
    await window.maintainerDesk.clearLocalData()
    await refreshState()
    setRepositoryFilter('all')
    setSelectedFindingId('')
    setRoute('queue')
    setNotice('Local repository data and credentials were cleared.')
  }

  async function handleRegistryChecksToggle(enabled: boolean) {
    try {
      const result = await window.maintainerDesk.setRegistryChecksEnabled({
        enabled,
        confirmed: enabled,
      })
      await refreshState()
      setNotice(
        result
          ? 'Public npm registry checks enabled. Scan again to compare supported lockfiles.'
          : enabled
            ? 'Public registry checks remain off.'
            : 'Public registry checks disabled; registry findings were removed.',
      )
    } catch {
      setNotice('The dependency freshness setting could not be saved.')
    }
  }

  function openFindingAction() {
    if (!activeFinding) return
    setFixOpen(true)
  }

  function reviewCoverageFinding(finding: Finding) {
    setRoute('queue')
    setFilter(finding.category)
    setRepositoryFilter(finding.repositoryId)
    setSearch('')
    setSelectedFindingId(finding.id)
  }

  if (loading || !state) {
    return (
      <main className="loading-screen">
        <span className="brand-mark">
          <FolderCheck size={19} />
        </span>
        <span>Starting Maintainer Desk…</span>
      </main>
    )
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-mark">
            <FolderCheck size={18} />
          </span>
          <span>
            maintainer<span className="brand-accent">desk</span>
          </span>
        </div>
        <div className="topbar-divider" />
        <span className="workspace-crumb">
          Workspace <span>/</span>{' '}
          {route === 'queue'
            ? 'Action queue'
            : route === 'repositories'
              ? 'Repositories'
              : 'Settings'}
        </span>
        <div className="topbar-spacer" />
        <span className={`connection-status${state.connected ? ' is-connected' : ''}`}>
          <span />
          {state.connected
            ? `Connected${state.account?.login ? ` · ${state.account.login}` : ''}`
            : state.rememberedTokenIssue
              ? 'Reconnect required'
              : state.rememberedToken
                ? 'Remembered session'
                : 'Local demo'}
        </span>
        <button
          className="button button--top-quiet"
          type="button"
          aria-label="Help and privacy settings"
          onClick={() => setRoute('settings')}
        >
          <CircleHelp size={15} />
          <span>Help & privacy</span>
        </button>
        {state.connected ? (
          <button
            className="button button--primary button--scan"
            type="button"
            disabled={scanning || selectedRepositoryIds.length === 0}
            onClick={() => void handleScan()}
          >
            {scanning ? <span className="spinner" aria-hidden="true" /> : <Activity size={15} />}
            {scanning ? 'Scanning…' : 'Scan selected'}
          </button>
        ) : (
          <button
            className="button button--primary button--scan"
            type="button"
            onClick={() => setConnectOpen(true)}
          >
            <GitBranch size={15} />
            Connect GitHub
          </button>
        )}
      </header>

      <div className="workspace">
        <aside className="sidebar" aria-label="Workspace navigation">
          <div className="sidebar-main">
            <p className="sidebar-caption">WORKSPACE</p>
            <button
              className={`nav-item${route === 'queue' ? ' is-active' : ''}`}
              type="button"
              aria-label="Action queue"
              onClick={() => setRoute('queue')}
            >
              <LayoutDashboard size={16} />
              <span>Action queue</span>
              <span className="nav-count">{findings.length}</span>
            </button>
            <button
              className={`nav-item${route === 'repositories' ? ' is-active' : ''}`}
              type="button"
              aria-label="Repositories"
              onClick={() => setRoute('repositories')}
            >
              <GitBranch size={16} />
              <span>Repositories</span>
              <span className="nav-count">{repositories.length}</span>
            </button>
            <button
              className={`nav-item${route === 'settings' ? ' is-active' : ''}`}
              type="button"
              aria-label="Settings"
              onClick={() => setRoute('settings')}
            >
              <Settings2 size={16} />
              <span>Settings</span>
            </button>

            <div className="sidebar-section-heading">
              <span>SCAN REPOSITORIES</span>
              <button
                className="icon-button icon-button--small"
                type="button"
                aria-label="Select repositories for scanning"
                onClick={() => setShowRepoSelection((shown) => !shown)}
              >
                <ListFilter size={14} />
              </button>
            </div>
            <button
              className={`repo-nav-item${repositoryFilter === 'all' ? ' is-selected' : ''}`}
              type="button"
              aria-label="Filter all repositories"
              onClick={() => setRepositoryFilter('all')}
            >
              <span className="repo-avatar repo-avatar--all">
                <GitBranch size={14} />
              </span>
              <span className="repo-nav-name">All repositories</span>
              <span className="repo-nav-count">{findings.length}</span>
            </button>
            <div className="repo-nav-list">
              {repositories.map((repository, index) => {
                const selectedForScan = demo || selectedRepositoryIds.includes(repository.id)
                return (
                  <div
                    className={`repo-nav-row${repositoryFilter === repository.id ? ' is-selected' : ''}`}
                    key={repository.id}
                  >
                    <button
                      className="repo-nav-main"
                      type="button"
                      aria-label={`Filter findings for ${repository.owner}/${repository.name}`}
                      onClick={() => setRepositoryFilter(repository.id)}
                      title={`${repository.owner}/${repository.name}`}
                    >
                      <span className={`repo-avatar repo-avatar--${index % 4}`}>
                        {initials(repository)}
                      </span>
                      <span className="repo-nav-name">{repository.name}</span>
                      <span className="repo-nav-count">
                        {
                          findings.filter((finding) => finding.repositoryId === repository.id)
                            .length
                        }
                      </span>
                    </button>
                    {!demo && showRepoSelection && (
                      <label className="repo-scan-toggle">
                        <input
                          aria-label={`Include ${repository.owner}/${repository.name} in scans`}
                          type="checkbox"
                          checked={selectedForScan}
                          onChange={() => void toggleScanRepository(repository.id)}
                        />
                      </label>
                    )}
                  </div>
                )
              })}
            </div>
            {showRepoSelection && !demo && (
              <p className="sidebar-hint">Select up to 25. All access is read only.</p>
            )}
            {demo && (
              <p className="sidebar-hint sidebar-hint--demo">
                Sample data is labeled throughout. Connect GitHub to inspect your own repos.
              </p>
            )}
          </div>
          <div className="sidebar-bottom">
            <div className="privacy-status">
              <span>
                <LockKeyhole size={13} />
              </span>
              <div>
                <strong>Private by default</strong>
                <small>No Maintainer Desk server</small>
              </div>
            </div>
            <div className="sidebar-user">
              <span className="user-avatar">
                {state.account?.login?.slice(0, 1).toUpperCase() ?? 'R'}
              </span>
              <div>
                <strong>{state.account?.login ?? 'Local workspace'}</strong>
                <small>{state.connected ? 'GitHub connected' : 'Personal workspace'}</small>
              </div>
              <ChevronDown size={14} />
            </div>
          </div>
        </aside>

        {route === 'settings' ? (
          <SettingsPage
            state={state}
            onDisconnect={() => void handleDisconnect()}
            onClear={() => void handleClearData()}
            onConnect={() => setConnectOpen(true)}
            onToggleRegistryChecks={(enabled) => void handleRegistryChecksToggle(enabled)}
          />
        ) : route === 'repositories' ? (
          <RepositoriesPage
            repositories={repositories}
            selectedIds={selectedRepositoryIds}
            connected={state.connected}
            demo={demo}
            onToggle={(id) => void toggleScanRepository(id)}
            onConnect={() => setConnectOpen(true)}
          />
        ) : (
          <main className="main-content">
            <div className="page-heading">
              <div>
                <span className="eyebrow">MAINTAINER WORKSPACE</span>
                <h1>Action queue</h1>
                <p>
                  {state.connected
                    ? 'A prioritized view of the signals that need your attention.'
                    : 'One calm place to see what your repositories may need next.'}
                </p>
              </div>
              <div className="page-heading__actions">
                <span className="scan-age">
                  <Clock3 size={13} />
                  <span title={scanFreshness.exactLabel}>Scanned {scanFreshness.ageLabel}</span>
                </span>
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Sort findings by priority"
                  title="Sorted by severity, confidence, then issue age"
                >
                  <ArrowDownUp size={15} />
                </button>
              </div>
            </div>

            {demo && (
              <div className="demo-banner">
                <span className="demo-banner__icon">
                  <Sparkles size={16} />
                </span>
                <div>
                  <strong>Sample workspace</strong>
                  <span>
                    Fictional signals help you explore the workflow. No repository data is
                    connected.
                  </span>
                </div>
                <button className="text-link" type="button" onClick={() => setConnectOpen(true)}>
                  Connect your GitHub <ArrowUpRight size={13} />
                </button>
              </div>
            )}
            <ScanStatusBanner
              connected={state.connected}
              hasLocalRepositories={!demo && Boolean(snapshot?.repositories.length)}
              lastScanAt={snapshot?.lastScanAt ?? null}
              findings={demo ? [] : findings}
              scanning={scanning}
              snapshotStorage={state.snapshotStorage}
              rememberedTokenIssue={state.rememberedTokenIssue}
              onReconnect={() => setConnectOpen(true)}
              onScan={() => void handleScan()}
              onReview={reviewCoverageFinding}
              onOpenSettings={() => setRoute('settings')}
            />

            <section className="summary-strip" aria-label="Finding summary">
              <SummaryStat
                label="Needs attention"
                value={String(urgentCount).padStart(2, '0')}
                sub="high or critical"
                tone="danger"
                icon={<Activity size={15} />}
              />
              <SummaryStat
                label="Security alerts"
                value={String(securityCount).padStart(2, '0')}
                sub="open findings"
                tone="warning"
                icon={<ShieldCheck size={15} />}
              />
              <SummaryStat
                label="Workflow failures"
                value={String(failingCount).padStart(2, '0')}
                sub="recent runs"
                tone="violet"
                icon={<Workflow size={15} />}
              />
              <SummaryStat
                label="Issue follow-ups"
                value={String(issueCount).padStart(2, '0')}
                sub="may need a reply"
                tone="cyan"
                icon={<BookOpenText size={15} />}
              />
            </section>

            <div className="queue-layout">
              <section className="queue-panel" aria-label="Prioritized findings">
                <div className="queue-panel__header">
                  <div>
                    <div className="queue-title-row">
                      <h2>Prioritized findings</h2>
                      <span className="queue-total">{matchingFindings.length}</span>
                    </div>
                    <p>Evidence-backed actions across your selected repositories</p>
                  </div>
                  <label className="queue-search">
                    <Search size={14} />
                    <span className="sr-only">Search findings</span>
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search queue"
                    />
                  </label>
                </div>
                <div className="filter-bar" aria-label="Filter by category">
                  {categories.map((category) => (
                    <button
                      key={category}
                      className={`filter-chip${filter === category ? ' is-active' : ''}`}
                      type="button"
                      aria-pressed={filter === category}
                      onClick={() => setFilter(category)}
                    >
                      {category === 'all' ? 'All signals' : categoryLabels[category]}
                    </button>
                  ))}
                </div>
                <div className="finding-list" role="list" aria-label="Findings sorted by priority">
                  {matchingFindings.map((finding) => (
                    <div role="listitem" key={finding.id}>
                      <FindingRow
                        finding={finding}
                        selected={finding.id === activeFinding?.id}
                        onSelect={setSelectedFindingId}
                      />
                    </div>
                  ))}
                  {!matchingFindings.length && (
                    <EmptyQueue
                      connected={state.connected}
                      onConnect={() => setConnectOpen(true)}
                    />
                  )}
                </div>
                <div className="queue-footnote">
                  <span className="footnote-dot" />
                  <span>Sorted by severity, evidence confidence, and issue age</span>
                  <button
                    type="button"
                    className="icon-button icon-button--small"
                    title="Priority is deterministic and transparent"
                  >
                    <CircleHelp size={13} />
                  </button>
                </div>
              </section>
              <FindingDetail
                finding={activeFinding}
                demo={demo}
                onOpenSource={(url) => void window.maintainerDesk.openExternal(url)}
                onPreviewFix={openFindingAction}
                onCreatePullRequest={openFindingAction}
              />
            </div>
            <footer className="page-footer">
              <span>
                <LockKeyhole size={12} />
                Repository data stays on this device
              </span>
              <span>Maintainer Desk · Open source · Apache-2.0</span>
            </footer>
          </main>
        )}
      </div>

      {notice && (
        <div className="toast" role="status">
          <span className="toast-indicator" />
          {notice}
          <button
            className="icon-button icon-button--small"
            aria-label="Dismiss message"
            type="button"
            onClick={() => setNotice('')}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {connectOpen && (
        <ConnectionDialog
          canRemember={state.canRemember}
          githubAppAuthAvailable={state.githubAppAuthAvailable}
          githubAppInstallUrl={state.githubAppInstallUrl}
          initialSelection={selectedRepositoryIds}
          onClose={() => setConnectOpen(false)}
          onConnected={async () => {
            await refreshState()
            setRepositoryFilter('all')
            setRoute('queue')
            setNotice('GitHub connected. Choose a repository and scan when you’re ready.')
          }}
        />
      )}
      {fixOpen && activeFinding?.fixPreview && (
        <FixPreviewDialog
          finding={activeFinding}
          demo={demo}
          onClose={() => setFixOpen(false)}
          onContinueToPullRequest={() => {
            setFixOpen(false)
            setPrOpen(true)
          }}
        />
      )}
      {prOpen && activeFinding?.fixPreview && (
        <PullRequestDialog finding={activeFinding} onClose={() => setPrOpen(false)} />
      )}
    </div>
  )
}

function SummaryStat({
  label,
  value,
  sub,
  tone,
  icon,
}: {
  label: string
  value: string
  sub: string
  tone: string
  icon: import('react').ReactNode
}) {
  return (
    <div className={`summary-stat summary-stat--${tone}`}>
      <div className="summary-stat__top">
        <span>{label}</span>
        <span className="summary-stat__icon">{icon}</span>
      </div>
      <div className="summary-stat__bottom">
        <strong>{value}</strong>
        <small>{sub}</small>
      </div>
    </div>
  )
}

function SettingsPage({
  state,
  onDisconnect,
  onClear,
  onConnect,
  onToggleRegistryChecks,
}: {
  state: AppState
  onDisconnect: () => void
  onClear: () => void
  onConnect: () => void
  onToggleRegistryChecks: (enabled: boolean) => void
}) {
  return (
    <main className="settings-content">
      <div className="page-heading">
        <div>
          <span className="eyebrow">PREFERENCES</span>
          <h1>Settings & privacy</h1>
          <p>Control access, local retention, and what Maintainer Desk can write.</p>
        </div>
      </div>
      <section className="settings-section">
        <div className="settings-section__heading">
          <div>
            <h2>GitHub access</h2>
            <p>Read only for scans. Pull request writes always use a separate one-time token.</p>
          </div>
          <span className={`settings-state${state.connected ? ' is-on' : ''}`}>
            <span />
            {state.connected
              ? 'Connected'
              : state.rememberedTokenIssue
                ? 'Reconnect required'
                : state.rememberedToken
                  ? 'Remember me saved'
                  : 'Disconnected'}
          </span>
        </div>
        <div className="settings-detail">
          <div className="settings-icon">
            <GitBranch size={17} />
          </div>
          <div>
            <strong>
              {state.account?.login
                ? `Connected as @${state.account.login}`
                : state.rememberedTokenIssue
                  ? 'Saved token needs attention'
                  : 'Personal access token'}
            </strong>
            <p>
              {state.connected
                ? 'Selected repositories can be scanned with the read-only token held in app memory.'
                : state.rememberedTokenIssue
                  ? state.rememberedTokenIssue === 'secure-storage-unavailable'
                    ? 'Secure storage could not open the saved token. Unlock it and restart, or reconnect for this session; your local snapshot remains available.'
                    : 'The saved token could not restore your session. Reconnect to replace it; your local snapshot remains available.'
                  : 'A remembered token can restore your session using the OS credential store.'}
            </p>
          </div>
          {state.connected ? (
            <button className="button button--quiet" type="button" onClick={onDisconnect}>
              Disconnect
            </button>
          ) : (
            <button className="button button--primary" type="button" onClick={onConnect}>
              Connect GitHub
            </button>
          )}
        </div>
        <div className="permission-summary">
          <span>
            <Check size={13} />
            Metadata
          </span>
          <span>
            <Check size={13} />
            Contents read
          </span>
          <span>
            <Check size={13} />
            Actions read
          </span>
          <span>
            <Check size={13} />
            Checks read
          </span>
          <span>
            <Check size={13} />
            Issues read
          </span>
          <span>
            <Check size={13} />
            Pull requests read
          </span>
          <span>
            <Check size={13} />
            Dependabot read
          </span>
          <span>
            <Check size={13} />
            Code scanning read
          </span>
        </div>
      </section>
      <DependencyRegistrySetting
        enabled={state.snapshot.registryChecksEnabled}
        onToggle={onToggleRegistryChecks}
      />
      <section className="settings-section">
        <div className="settings-section__heading">
          <div>
            <h2>Local data</h2>
            <p>
              Findings and selected repository names are cached on this device to make the queue
              useful between scans.
            </p>
          </div>
        </div>
        <div className="retention-card">
          <div className="settings-icon settings-icon--cyan">
            <LockKeyhole size={17} />
          </div>
          <div>
            <strong>Stored locally in your app data folder</strong>
            <p>
              Repository names, issue titles, links, and derived findings are not uploaded to
              Maintainer Desk. Workflow files are parsed locally; source files and comment text are
              not stored. Clear the full local snapshot at any time.
            </p>
          </div>
        </div>
        <div className="settings-actions">
          <button className="button button--danger-quiet" type="button" onClick={onClear}>
            Clear local data
          </button>
          <span>Also removes any remembered GitHub token.</span>
        </div>
      </section>
      <section className="settings-section">
        <div className="settings-section__heading">
          <div>
            <h2>Privacy commitments</h2>
            <p>Maintainer Desk runs without a hosted service, telemetry, or cloud AI.</p>
          </div>
        </div>
        <ul className="privacy-list">
          <li>
            <ShieldCheck size={15} />
            <span>GitHub requests go directly from this device to GitHub.</span>
          </li>
          <li>
            <LockKeyhole size={15} />
            <span>Repository scripts and workflows are inspected as data and never executed.</span>
          </li>
          <li>
            <GitPullRequest size={15} />
            <span>
              Pull request creation requires a local preview, a separate write token, and your
              explicit confirmation.
            </span>
          </li>
        </ul>
      </section>
      <div className="settings-version">
        <span className="brand-mark brand-mark--small">
          <FolderCheck size={13} />
        </span>
        <span>Maintainer Desk 0.1.0</span>
        <span>Apache-2.0</span>
        <span className="settings-version__hint">
          Repository URL will be added after the public name is settled
        </span>
      </div>
    </main>
  )
}

function RepositoriesPage({
  repositories,
  selectedIds,
  connected,
  demo,
  onToggle,
  onConnect,
}: {
  repositories: Repository[]
  selectedIds: string[]
  connected: boolean
  demo: boolean
  onToggle: (id: string) => void
  onConnect: () => void
}) {
  return (
    <main className="repositories-content">
      <div className="page-heading">
        <div>
          <span className="eyebrow">REPOSITORY SCOPE</span>
          <h1>Repositories</h1>
          <p>Choose up to 25 repositories for read-only maintenance scans.</p>
        </div>
        {!connected && (
          <button className="button button--primary" type="button" onClick={onConnect}>
            <GitBranch size={15} />
            Connect GitHub
          </button>
        )}
      </div>
      {demo && (
        <div className="demo-banner">
          <span className="demo-banner__icon">
            <Sparkles size={16} />
          </span>
          <div>
            <strong>Sample repositories</strong>
            <span>Examples are fictional and never sent to GitHub.</span>
          </div>
          <button className="text-link" type="button" onClick={onConnect}>
            Connect GitHub <ArrowUpRight size={13} />
          </button>
        </div>
      )}
      {repositories.length ? (
        <div className="repository-table">
          <div className="repository-table__header">
            <span>Repository</span>
            <span>Visibility</span>
            <span>Updated</span>
            <span>Scan</span>
          </div>
          {repositories.map((repository, index) => (
            <div className="repository-table__row" key={repository.id}>
              <span className="repository-table__name">
                <span className={`repo-avatar repo-avatar--${index % 4}`}>
                  {initials(repository)}
                </span>
                <span>
                  <strong>
                    {repository.owner}/{repository.name}
                  </strong>
                  <small>{repository.description || 'No description provided'}</small>
                </span>
              </span>
              <span className="repository-visibility">
                {repository.private ? (
                  <>
                    <LockKeyhole size={13} />
                    Private
                  </>
                ) : (
                  'Public'
                )}
              </span>
              <span className="repository-updated">
                {new Date(repository.updatedAt).toLocaleDateString()}
              </span>
              <span className="repository-select">
                {demo ? (
                  <span className="demo-indicator">Demo</span>
                ) : (
                  <label>
                    <input
                      aria-label={`Include ${repository.owner}/${repository.name} in scans`}
                      type="checkbox"
                      checked={selectedIds.includes(repository.id)}
                      onChange={() => onToggle(repository.id)}
                    />
                    <span className="sr-only">Include in scan</span>
                  </label>
                )}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="settings-empty">
          <span className="empty-detail-icon">
            <GitBranch size={20} />
          </span>
          <h2>No repositories listed yet</h2>
          <p>Connect with a fine-grained token and choose repositories to scan.</p>
          <button className="button button--primary" type="button" onClick={onConnect}>
            Connect GitHub
          </button>
        </div>
      )}
    </main>
  )
}
