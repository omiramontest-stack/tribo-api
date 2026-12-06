import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import type { GetOrgAnalyticsUseCase } from '../../application/analytics/useCases/GetOrgAnalyticsUseCase.js'
import type { GetWalletAnalyticsUseCase } from '../../application/analytics/useCases/GetWalletAnalyticsUseCase.js'
import { authenticate, requireOrgContext } from '../middlewares/authenticate.js'
import {
  ANALYTICS_PRESET_DAYS, InvalidAnalyticsRangeError, customRange, presetRange,
  type AnalyticsPreset, type AnalyticsRange,
} from '../../domain/analytics/AnalyticsRange.js'
import type { ListActivityUseCase } from '../../application/analytics/useCases/ListActivityUseCase.js'
import type { GetAnalyticsSectionsUseCase } from '../../application/analytics/useCases/GetAnalyticsSectionsUseCase.js'
import type { GetAnalyticsLayoutUseCase, SaveAnalyticsLayoutUseCase } from '../../application/analytics/useCases/AnalyticsLayoutUseCases.js'
import { ANALYTICS_SECTION_IDS } from '../../domain/analytics/sections/AnalyticsSections.js'
import { MAX_LAYOUT_WIDGETS, WIDGET_ID_MAX_LENGTH, WIDGET_ID_PATTERN } from '../../domain/analytics/sections/AnalyticsLayout.js'
import type { ActivityFilters } from '../../domain/analytics/entities/ActivityEntry.js'
import { PASS_EVENT_TYPES } from '../../domain/analytics/entities/PassEvent.js'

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
      ctx.addIssue({ code: 'custom', message: 'Invalid event type' })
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

const sectionsQuerySchema = z.object({
  sections: z.string().min(1).transform((raw, ctx) => {
    const parsed = z.array(z.enum(ANALYTICS_SECTION_IDS)).min(1).safeParse(raw.split(LIST_SEPARATOR).map(v => v.trim()).filter(Boolean))
    if (!parsed.success) {
      ctx.addIssue({ code: 'custom', message: 'Invalid section' })
      return z.NEVER
    }
    return parsed.data
  }),
  walletId: z.string().min(1).optional(),
})

const layoutBodySchema = z.object({
  widgets: z.array(z.string().max(WIDGET_ID_MAX_LENGTH).regex(WIDGET_ID_PATTERN)).max(MAX_LAYOUT_WIDGETS),
  compareWithPrevious: z.boolean(),
})

const DEFAULT_PRESET: AnalyticsPreset = '30d'
const PRESETS = Object.keys(ANALYTICS_PRESET_DAYS) as [AnalyticsPreset, ...AnalyticsPreset[]]

/** `?period=7d` (preset) o `?from=AAAA-MM-DD&to=AAAA-MM-DD` (rango personalizado, inclusivo). */
const rangeQuerySchema = z.object({
  period: z.enum(PRESETS).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
})

type RangeResult = { range: AnalyticsRange } | { error: string }

function parseRange(rawQuery: unknown): RangeResult {
  const query = rangeQuerySchema.safeParse(rawQuery)
  if (!query.success) return { error: 'Periodo inválido' }
  const { period, from, to } = query.data
  if (from || to) {
    if (!from || !to) return { error: 'Indica fecha inicial y final' }
    try {
      return { range: customRange(from, to) }
    } catch (e) {
      if (e instanceof InvalidAnalyticsRangeError) return { error: e.message }
      throw e
    }
  }
  return { range: presetRange(period ?? DEFAULT_PRESET) }
}

export function analyticsRoutes(
  getOrgAnalytics: GetOrgAnalyticsUseCase,
  getWalletAnalytics: GetWalletAnalyticsUseCase,
  listActivity: ListActivityUseCase,
  getAnalyticsSections: GetAnalyticsSectionsUseCase,
  getAnalyticsLayout: GetAnalyticsLayoutUseCase,
  saveAnalyticsLayout: SaveAnalyticsLayoutUseCase,
) {
  return async (app: FastifyInstance) => {
    app.addHook('preHandler', authenticate)
    app.addHook('preHandler', requireOrgContext)

    app.get('/organizations/:orgId/analytics', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const parsed = parseRange(request.query)
      if ('error' in parsed) return reply.code(400).send({ error: 'INVALID_RANGE', message: parsed.error })

      reply.send(await getOrgAnalytics.run({
        organizationId: orgId,
        adminId: request.admin.adminId,
        range: parsed.range,
      }))
    })

    // Secciones opcionales del tablero (solo las pedidas), para la org o una wallet.
    app.get('/organizations/:orgId/analytics/sections', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const parsed = parseRange(request.query)
      if ('error' in parsed) return reply.code(400).send({ error: 'INVALID_RANGE', message: parsed.error })
      const query = sectionsQuerySchema.safeParse(request.query)
      if (!query.success) return reply.code(400).send({ error: 'Invalid input', details: query.error.flatten() })

      reply.send(await getAnalyticsSections.run({
        organizationId: orgId,
        adminId: request.admin.adminId,
        walletId: query.data.walletId,
        range: parsed.range,
        sections: query.data.sections,
      }))
    })

    // Tablero personalizado del miembro (secciones agregadas). Sin guardar = vista clásica.
    app.get('/organizations/:orgId/analytics/layout', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })
      reply.send(await getAnalyticsLayout.run({ organizationId: orgId, adminId: request.admin.adminId }))
    })

    app.put('/organizations/:orgId/analytics/layout', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })
      const body = layoutBodySchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })
      reply.send(await saveAnalyticsLayout.run({ organizationId: orgId, adminId: request.admin.adminId, layout: body.data }))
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

    app.get('/organizations/:orgId/wallets/:walletId/analytics', async (request, reply) => {
      const { orgId, walletId } = request.params as { orgId: string; walletId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })

      const parsed = parseRange(request.query)
      if ('error' in parsed) return reply.code(400).send({ error: 'INVALID_RANGE', message: parsed.error })

      reply.send(await getWalletAnalytics.run({
        walletId,
        organizationId: orgId,
        adminId: request.admin.adminId,
        range: parsed.range,
      }))
    })
  }
}
