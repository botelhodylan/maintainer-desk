import { describe, expect, it } from 'vitest'
import { getScanFreshness, SCAN_STALE_AFTER_MS } from './scanFreshness'

describe('scan freshness labels', () => {
  const now = Date.parse('2026-10-13T12:00:00.000Z')

  it('labels missing and invalid scan times without claiming fresh data', () => {
    expect(getScanFreshness(null, now)).toMatchObject({
      ageLabel: 'not scanned yet',
      exactLabel: 'Not scanned yet',
      stale: false,
    })
    expect(getScanFreshness('not-a-date', now)).toMatchObject({
      ageLabel: 'time unavailable',
      exactLabel: 'Scan time unavailable',
      stale: false,
    })
  })

  it('uses readable relative ages and marks scans stale after 24 hours', () => {
    expect(getScanFreshness(new Date(now - 30_000).toISOString(), now)).toMatchObject({
      ageLabel: 'just now',
      stale: false,
    })
    expect(getScanFreshness(new Date(now - 5 * 60_000).toISOString(), now)).toMatchObject({
      ageLabel: '5 minutes ago',
      stale: false,
    })
    expect(getScanFreshness(new Date(now - 3 * 60 * 60_000).toISOString(), now)).toMatchObject({
      ageLabel: '3 hours ago',
      stale: false,
    })
    expect(getScanFreshness(new Date(now - SCAN_STALE_AFTER_MS).toISOString(), now)).toMatchObject({
      ageLabel: '1 day ago',
      stale: true,
    })
  })
})
