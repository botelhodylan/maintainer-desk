import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { demoFindings } from '../data/demoFindings'
import FindingRow from './FindingRow'

const issueFollowUp = demoFindings.find((finding) => finding.id === 'demo-issue-thread')

if (!issueFollowUp) throw new Error('Missing issue follow-up demo finding')

describe('Finding row', () => {
  it('uses the supplied clock for relative activity labels', () => {
    render(
      <FindingRow
        finding={issueFollowUp}
        selected={false}
        onSelect={() => {}}
        now={Date.parse('2026-10-14T00:00:00.000Z')}
      />,
    )

    expect(screen.getByText('4d ago')).toBeVisible()
  })
})
