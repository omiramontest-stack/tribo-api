import type { PrismaClient } from '@prisma/client'
import type { AnalyticsLayoutRepository } from '../../../domain/analytics/repository/AnalyticsLayoutRepository.js'
import { sanitizeAnalyticsLayout, type AnalyticsLayout } from '../../../domain/analytics/sections/AnalyticsLayout.js'

export class AnalyticsLayoutPrismaRepository implements AnalyticsLayoutRepository {
  constructor(private readonly _db: PrismaClient) {}

  async find(organizationId: string, adminId: string): Promise<AnalyticsLayout | null> {
    const member = await this._db.organizationMember.findUnique({
      where: { organizationId_adminId: { organizationId, adminId } },
      select: { analyticsLayout: true },
    })
    return member?.analyticsLayout ? sanitizeAnalyticsLayout(member.analyticsLayout) : null
  }

  async save(organizationId: string, adminId: string, layout: AnalyticsLayout): Promise<void> {
    await this._db.organizationMember.update({
      where: { organizationId_adminId: { organizationId, adminId } },
      data: { analyticsLayout: { widgets: layout.widgets, compareWithPrevious: layout.compareWithPrevious } },
    })
  }
}
