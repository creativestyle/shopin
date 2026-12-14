/**
 * Reads MAINTENANCE_MODE, the one switch both apps read at start: trimmed, any case, `true`, `false` or empty (off).
 * Any other value throws, naming the variable.
 */
export function readMaintenanceMode(value = ''): boolean {
  const normalized = value.trim().toLowerCase()
  if (normalized === 'true' || normalized === 'false' || normalized === '') {
    return normalized === 'true'
  }
  throw new Error(
    `MAINTENANCE_MODE must be true, false or empty, not "${value}"`
  )
}
