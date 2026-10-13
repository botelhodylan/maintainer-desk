import { LockKeyhole } from 'lucide-react'

export interface DependencyRegistrySettingProps {
  enabled: boolean
  onToggle: (enabled: boolean) => void
}

export default function DependencyRegistrySetting({
  enabled,
  onToggle,
}: DependencyRegistrySettingProps) {
  return (
    <section className="settings-section registry-setting">
      <div className="settings-section__heading">
        <div>
          <h2>Dependency freshness</h2>
          <p>Compare npm lockfile versions with the public npm registry.</p>
        </div>
        <span className={`settings-state${enabled ? ' is-on' : ''}`}>
          <span />
          {enabled ? 'ON · npm requests enabled' : 'OFF · no registry requests'}
        </span>
      </div>
      <div className="retention-card registry-setting__card">
        <div className="settings-icon settings-icon--cyan">
          <LockKeyhole size={17} />
        </div>
        <div className="registry-setting__copy" id="registry-consent-details">
          <strong>Optional public npm lookups</strong>
          <p>
            When enabled, direct dependency package names from supported root lockfiles are sent
            directly to registry.npmjs.org. Package names can be confidential. The registry can see
            your network address and request times; package versions, repository names, source
            files, and your GitHub token stay on this device.
          </p>
          <p>
            Checks root dependencies in package-lock.json, npm-shrinkwrap.json, and pnpm-lock.yaml.
            Workspace packages and other ecosystems remain marked incomplete and continue to use
            Dependabot or Renovate signals.
          </p>
        </div>
        <button
          className={`registry-setting__switch${enabled ? ' is-on' : ''}`}
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Public npm registry checks"
          aria-describedby="registry-consent-details"
          onClick={() => onToggle(!enabled)}
        >
          <span />
        </button>
      </div>
    </section>
  )
}
