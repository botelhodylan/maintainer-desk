import type { FindingCategory, Severity } from './types'

export const categoryLabels: Record<FindingCategory, string> = {
  security: 'Security',
  dependencies: 'Dependencies',
  workflows: 'Workflows',
  documentation: 'Documentation',
  issues: 'Issues',
  quality: 'Code quality',
}

export const severityLabels: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
}
