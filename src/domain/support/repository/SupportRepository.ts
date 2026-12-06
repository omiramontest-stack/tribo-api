import type {
  CustomerSearchResult,
  PlatformStaff,
  SupportAccessLogEntry,
  SupportAccessMode,
  SupportSession,
} from '../entities/SupportSession.js'

export interface NewSupportSession {
  tokenHash: string
  staffAdminId: string
  targetAdminId: string
  organizationId: string
  mode: SupportAccessMode
  reason: string
  ip: string | null
  userAgent: string | null
  expiresAt: Date
}

export interface SupportAuditEntry {
  sessionId: string
  method: string
  path: string
  statusCode: number
}

export interface SupportRepository {
  /** Devuelve el empleado solo si no está revocado. */
  findActiveStaff(adminId: string): Promise<PlatformStaff | null>
  searchCustomers(query: string, limit: number): Promise<CustomerSearchResult[]>
  createSession(data: NewSupportSession): Promise<SupportSession>
  findSessionByTokenHash(tokenHash: string): Promise<SupportSession | null>
  endSession(sessionId: string, endedAt: Date): Promise<void>
  logAccess(entry: SupportAuditEntry): Promise<void>

  // ── Lado del cliente ──
  isSupportAccessAllowed(organizationId: string): Promise<boolean>
  setSupportAccessAllowed(organizationId: string, allowed: boolean): Promise<void>
  endActiveSessionsByOrganization(organizationId: string, endedAt: Date): Promise<void>
  listSessionsByOrganization(organizationId: string, limit: number): Promise<SupportAccessLogEntry[]>
}
