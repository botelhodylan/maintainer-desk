export const SCAN_STALE_AFTER_MS = 24 * 60 * 60 * 1000

export interface ScanFreshness {
  ageLabel: string
  exactLabel: string
  stale: boolean
}

export function getScanFreshness(lastScanAt: string | null, now = Date.now()): ScanFreshness {
  if (!lastScanAt)
    return { ageLabel: 'not scanned yet', exactLabel: 'Not scanned yet', stale: false }

  const scannedAt = Date.parse(lastScanAt)
  if (Number.isNaN(scannedAt))
    return { ageLabel: 'time unavailable', exactLabel: 'Scan time unavailable', stale: false }

  const ageMs = Math.max(0, now - scannedAt)
  const minutes = Math.floor(ageMs / 60_000)
  const hours = Math.floor(ageMs / (60 * 60_000))
  const days = Math.floor(ageMs / SCAN_STALE_AFTER_MS)
  const ageLabel =
    minutes < 1
      ? 'just now'
      : minutes < 60
        ? `${minutes} minute${minutes === 1 ? '' : 's'} ago`
        : hours < 24
          ? `${hours} hour${hours === 1 ? '' : 's'} ago`
          : `${days} day${days === 1 ? '' : 's'} ago`

  return {
    ageLabel,
    exactLabel: new Date(scannedAt).toLocaleString(),
    stale: ageMs >= SCAN_STALE_AFTER_MS,
  }
}
