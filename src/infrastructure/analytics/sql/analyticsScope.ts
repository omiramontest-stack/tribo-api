import { Prisma } from '@prisma/client'
import type { PrismaClient } from '@prisma/client'
import type { AnalyticsRange, ChartGranularity } from '../../../domain/analytics/AnalyticsRange.js'
import { chartBucketKeys } from '../../../domain/analytics/AnalyticsRange.js'
import { SCAN_EVENT_TYPES } from '../../../domain/analytics/eventGroups.js'
import { bucketKey } from './businessTime.js'
import type { AnalyticsScope } from '../../../domain/analytics/repository/AnalyticsSectionsRepository.js'

export type { AnalyticsScope }

/**
 * Filtro de eventos (alias `e`) dentro del alcance, para métricas HISTÓRICAS (visitas,
 * canjes, ventas): incluye pases y wallets eliminados después, para que borrar un pase
 * no reescriba lo que ya pasó en periodos anteriores.
 */
export function eventScopeSql(scope: AnalyticsScope): Prisma.Sql {
  const wallet = scope.walletId ? Prisma.sql` AND e."walletId" = ${scope.walletId}` : Prisma.empty
  return Prisma.sql`e."organizationId" = ${scope.organizationId}${wallet}`
}

/** Igual que `eventScopeSql`, solo de pases vigentes (alias `p`): listas de clientes. */
export function activePassEventScopeSql(scope: AnalyticsScope): Prisma.Sql {
  return Prisma.sql`${eventScopeSql(scope)} AND p."deletedAt" IS NULL`
}

/** Filtro de pases activos (alias `p`, wallet `w`) dentro del alcance. */
export function passScopeSql(scope: AnalyticsScope): Prisma.Sql {
  const wallet = scope.walletId ? Prisma.sql` AND p."walletId" = ${scope.walletId}` : Prisma.empty
  return Prisma.sql`w."organizationId" = ${scope.organizationId} AND w."deletedAt" IS NULL AND p."deletedAt" IS NULL${wallet}`
}

export function inRangeSql(column: string, range: AnalyticsRange): Prisma.Sql {
  return Prisma.sql`${Prisma.raw(column)} >= ${range.from} AND ${Prisma.raw(column)} < ${range.to}`
}

export function eventTypesSql(types: readonly string[]): Prisma.Sql {
  return Prisma.sql`e."type"::text = ANY(${[...types]}::text[])`
}

/** Escaneos por barra del gráfico, con 0 en las barras sin actividad. */
export async function scanSeries(
  db: PrismaClient,
  scope: AnalyticsScope,
  range: AnalyticsRange,
  granularity: ChartGranularity,
): Promise<{ key: string; count: number }[]> {
  const rows = await db.$queryRaw<{ key: string; count: bigint }[]>`
    SELECT ${bucketKey('e."createdAt"', granularity)} AS key, COUNT(*)::bigint AS count
    FROM "PassEvent" e
    WHERE ${eventScopeSql(scope)} AND ${eventTypesSql(SCAN_EVENT_TYPES)} AND ${inRangeSql('e."createdAt"', range)}
    GROUP BY key`
  const counts = new Map(rows.map(r => [r.key, Number(r.count)]))
  return chartBucketKeys(range, granularity).map(key => ({ key, count: counts.get(key) ?? 0 }))
}
