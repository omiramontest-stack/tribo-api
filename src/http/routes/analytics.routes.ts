import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import type { GetOrgAnalyticsUseCase } from '../../application/analytics/useCases/GetOrgAnalyticsUseCase.js'
import type { GetWalletAnalyticsUseCase } from '../../application/analytics/useCases/GetWalletAnalyticsUseCase.js'
import { authenticate, requireOrgContext } from '../middlewares/authenticate.js'
import type { AnalyticsPeriod } from '../../domain/analytics/repository/AnalyticsRepository.js'
import type { ListActivityUseCase } from '../../application/analytics/useCases/ListActivityUseCase.js'
import type { ExportActivityCsvUseCase } from '../../application/analytics/useCases/ExportActivityCsvUseCase.js'
import type { ActivityFilters } from '../../domain/analytics/entities/ActivityEntry.js'
import { PASS_EVENT_TYPES } from '../../domain/analytics/entities/PassEvent.js'
import { localDateKey } from '../../infrastructure/analytics/utils/tzDate.js'

/** Longitud máxima del texto de búsqueda de cliente. */
const ACTIVITY_SEARCH_MAX_LENGTH = 100
const LIST_SEPARATOR = ','

/** Filtros de actividad en query string: `types=a,b&walletId=…&q=…&from=ISO&to=ISO`. */
const activityFiltersSchema = z.object({
  types: z.string().optional().transform((raw, ctx) => {
    if (!raw) return undefined
    const values = raw.split(LIST_SEPARATOR).map(v => v.trim()).filter(Boolean)
    const parsed = z.array(z.enum(PASS_EVENT_TYPES)).safeParse(values)
    if (!parsed.success) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid event type' })
      return z.NEVER
    }
    return parsed.data
  }),
  walletId: z.string().min(1).optional(),
  q: z.string().trim().max(ACTIVITY_SEARCH_MAX_LENGTH).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
})

const activityListSchema = activityFiltersSchema.extend({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().positive().optional(),
})

function toActivityFilters(q: z.infer<typeof activityFiltersSchema>): ActivityFilters {
  return { types: q.types, walletId: q.walletId, search: q.q, from: q.from, to: q.to }
}
const periodSchema = z.enum(['7d', '30d', '90d', '1y']).default('30d')

const periodToDays: Record<AnalyticsPeriod, number> = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 }

export function analyticsRoutes(
  getOrgAnalytics: GetOrgAnalyticsUseCase,
  getWalletAnalytics: GetWalletAnalyticsUseCase,
  listActivity: ListActivityUseCase,
  exportActivityCsv: ExportActivityCsvUseCase,
) {
  return async (app: FastifyInstance) => {
    app.addHook('preHandler', authenticate)
    app.addHook('preHandler', requireOrgContext)

    app.get('/organizations/:orgId/analytics', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const query = periodSchema.safeParse((request.query as { period?: string }).period)
      const period = query.success ? query.data : '30d'

      reply.send(await getOrgAnalytics.run({
        organizationId: orgId,
        adminId: request.admin.adminId,
        period,
      }))
    })

    // Historial de actividad paginado por cursor (sin tope total).
    app.get('/organizations/:orgId/analytics/activity', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const query = activityListSchema.safeParse(request.query)
      if (!query.success) return reply.code(400).send({ error: 'Invalid input', details: query.error.flatten() })

      reply.send(await listActivity.run({
        organizationId: orgId,
        adminId: request.admin.adminId,
        filters: toActivityFilters(query.data),
        cursor: query.data.cursor,
        limit: query.data.limit,
      }))
    })

    // Exportación CSV con los mismos filtros.
    app.get('/organizations/:orgId/analytics/activity/export', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const query = activityFiltersSchema.safeParse(request.query)
      if (!query.success) return reply.code(400).send({ error: 'Invalid input', details: query.error.flatten() })

      const result = await exportActivityCsv.run({
        organizationId: orgId,
        adminId: request.admin.adminId,
        filters: toActivityFilters(query.data),
      })
      reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="actividad-${localDateKey(new Date())}.csv"`)
        .header('X-Export-Truncated', String(result.truncated))
        .send(result.csv)
    })

    app.get('/organizations/:orgId/wallets/:walletId/analytics', async (request, reply) => {
      const { orgId, walletId } = request.params as { orgId: string; walletId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const query = periodSchema.safeParse((request.query as { period?: string }).period)
      const period = query.success ? query.data : '30d'

      reply.send(await getWalletAnalytics.run({
        walletId,
        organizationId: orgId,
        adminId: request.admin.adminId,
        days: periodToDays[period],
      }))
    })
  }
}
