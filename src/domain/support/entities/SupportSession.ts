export type StaffRole = 'support' | 'superadmin'
export type SupportAccessMode = 'read_only' | 'full'

export interface PlatformStaff {
  adminId: string
  email: string
  role: StaffRole
}

/** Sesión en la que un empleado de Tribo actúa como un cliente (read model con emails resueltos). */
export interface SupportSession {
  id: string
  staffAdminId: string
  staffEmail: string
  targetAdminId: string
  targetEmail: string
  targetEmailVerified: boolean
  organizationId: string
  organizationName: string
  mode: SupportAccessMode
  reason: string
  startedAt: string
  expiresAt: string
  endedAt: string | null
}

export function isSupportSessionActive(session: SupportSession, now: Date = new Date()): boolean {
  return session.endedAt === null && new Date(session.expiresAt).getTime() > now.getTime()
}

/** Lo que ve el cliente sobre cada acceso del equipo de Tribo a su organización. */
export interface SupportAccessLogEntry {
  id: string
  staffEmail: string
  targetEmail: string
  mode: SupportAccessMode
  reason: string
  startedAt: string
  expiresAt: string
  endedAt: string | null
  requestCount: number
}

/** Resultado de búsqueda: una fila por membresía (usuario + organización). */
export interface CustomerSearchResult {
  adminId: string
  email: string
  organizationId: string
  organizationName: string
  role: string
}
