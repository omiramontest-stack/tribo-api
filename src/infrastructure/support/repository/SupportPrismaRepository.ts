import type { PrismaClient, Prisma } from '@prisma/client'
import type {
  NewSupportSession,
  SupportAuditEntry,
  SupportRepository,
} from '../../../domain/support/repository/SupportRepository.js'
import type {
  CustomerSearchResult,
  PlatformStaff,
  SupportAccessLogEntry,
  SupportSession,
} from '../../../domain/support/entities/SupportSession.js'

const sessionInclude = {
  staff: { select: { email: true } },
  target: { select: { email: true, emailVerified: true } },
  organization: { select: { name: true } },
} satisfies Prisma.SupportSessionInclude

type SessionRow = Prisma.SupportSessionGetPayload<{ include: typeof sessionInclude }>

function toSession(row: SessionRow): SupportSession {
  return {
    id: row.id,
    staffAdminId: row.staffAdminId,
    staffEmail: row.staff.email,
    targetAdminId: row.targetAdminId,
    targetEmail: row.target.email,
    targetEmailVerified: row.target.emailVerified,
    organizationId: row.organizationId,
    organizationName: row.organization.name,
    mode: row.mode,
    reason: row.reason,
    startedAt: row.startedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
  }
}

export class SupportPrismaRepository implements SupportRepository {
  constructor(private readonly _db: PrismaClient) {}

  async findActiveStaff(adminId: string): Promise<PlatformStaff | null> {
    const row = await this._db.platformStaff.findFirst({
      where: { adminId, revokedAt: null, admin: { deletedAt: null } },
      include: { admin: { select: { email: true } } },
    })
    return row ? { adminId: row.adminId, email: row.admin.email, role: row.role } : null
  }

  async searchCustomers(query: string, limit: number): Promise<CustomerSearchResult[]> {
    const rows = await this._db.organizationMember.findMany({
      where: {
        deletedAt: null,
        admin: { deletedAt: null },
        organization: { deletedAt: null },
        OR: [
          { admin: { email: { contains: query, mode: 'insensitive' } } },
          { organization: { name: { contains: query, mode: 'insensitive' } } },
        ],
      },
      include: {
        admin: { select: { email: true } },
        organization: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })

    return rows.map((row) => ({
      adminId: row.adminId,
      email: row.admin.email,
      organizationId: row.organizationId,
      organizationName: row.organization.name,
      role: row.role,
    }))
  }

  async createSession(data: NewSupportSession): Promise<SupportSession> {
    const row = await this._db.supportSession.create({ data, include: sessionInclude })
    return toSession(row)
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SupportSession | null> {
    const row = await this._db.supportSession.findUnique({ where: { tokenHash }, include: sessionInclude })
    return row ? toSession(row) : null
  }

  async endSession(sessionId: string, endedAt: Date): Promise<void> {
    await this._db.supportSession.update({ where: { id: sessionId }, data: { endedAt } })
  }

  async logAccess(entry: SupportAuditEntry): Promise<void> {
    await this._db.supportAuditLog.create({ data: entry })
  }

  async isSupportAccessAllowed(organizationId: string): Promise<boolean> {
    const org = await this._db.organization.findUnique({
      where: { id: organizationId },
      select: { allowSupportAccess: true },
    })
    return org?.allowSupportAccess ?? false
  }

  async setSupportAccessAllowed(organizationId: string, allowed: boolean): Promise<void> {
    await this._db.organization.update({ where: { id: organizationId }, data: { allowSupportAccess: allowed } })
  }

  async endActiveSessionsByOrganization(organizationId: string, endedAt: Date): Promise<void> {
    await this._db.supportSession.updateMany({
      where: { organizationId, endedAt: null, expiresAt: { gt: endedAt } },
      data: { endedAt },
    })
  }

  async listSessionsByOrganization(organizationId: string, limit: number): Promise<SupportAccessLogEntry[]> {
    const rows = await this._db.supportSession.findMany({
      where: { organizationId },
      include: {
        staff: { select: { email: true } },
        target: { select: { email: true } },
        _count: { select: { auditLogs: true } },
      },
      orderBy: { startedAt: 'desc' },
      take: limit,
    })
    return rows.map((row) => ({
      id: row.id,
      staffEmail: row.staff.email,
      targetEmail: row.target.email,
      mode: row.mode,
      reason: row.reason,
      startedAt: row.startedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      endedAt: row.endedAt?.toISOString() ?? null,
      requestCount: row._count.auditLogs,
    }))
  }
}
