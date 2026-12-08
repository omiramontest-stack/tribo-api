/**
 * Archivar un negocio (soft delete): nunca se borran sus datos.
 *
 * - Al archivarlo deja de aparecer y nadie puede operarlo; su suscripción no se renueva
 *   al terminar el periodo pagado.
 * - Durante {@link ARCHIVE_GRACE_DAYS} días el dueño lo restaura tal como estaba.
 * - Pasada la gracia solo el equipo de Tribo puede restaurarlo.
 */
export const ARCHIVE_GRACE_DAYS = 30
export const MAX_ARCHIVE_REASON_LENGTH = 500

const DAY_MS = 86_400_000

export interface OrganizationArchive {
  organizationId: string
  name: string
  logoUrl: string | null
  /** Negocio que paga su plan; `null` si paga el suyo. */
  billingOrganizationId: string | null
  archivedAt: string
  archivedBy: string | null
  reason: string | null
}

/** Último momento en que el dueño puede restaurarlo por su cuenta. */
export function selfRestoreDeadline(archivedAt: string): Date {
  return new Date(new Date(archivedAt).getTime() + ARCHIVE_GRACE_DAYS * DAY_MS)
}

/** Negocios archivados antes de esta fecha ya vencieron su gracia: sus pases se anulan. */
export function passVoidingCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - ARCHIVE_GRACE_DAYS * DAY_MS)
}

export function canSelfRestore(archivedAt: string, now: Date = new Date()): boolean {
  return now <= selfRestoreDeadline(archivedAt)
}

/** Días completos que quedan para restaurarlo (0 si ya pasó la gracia). */
export function daysLeftToRestore(archivedAt: string, now: Date = new Date()): number {
  const remaining = selfRestoreDeadline(archivedAt).getTime() - now.getTime()
  return Math.max(0, Math.ceil(remaining / DAY_MS))
}

function normalizeName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es')
}

/** El dueño confirma escribiendo el nombre del negocio (sin importar mayúsculas ni espacios). */
export function matchesConfirmationName(organizationName: string, typed: string): boolean {
  return normalizeName(organizationName) === normalizeName(typed)
}

/** Motivo opcional: sin espacios sobrantes y `null` si quedó vacío. */
export function cleanArchiveReason(reason: string | null | undefined): string | null {
  const trimmed = reason?.trim() ?? ''
  return trimmed ? trimmed.slice(0, MAX_ARCHIVE_REASON_LENGTH) : null
}
