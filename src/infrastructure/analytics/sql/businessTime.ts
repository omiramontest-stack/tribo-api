import { Prisma } from '@prisma/client'
import type { ChartGranularity } from '../../../domain/analytics/AnalyticsRange.js'

/** Zona horaria del negocio (la del servidor, ver `tzDate.ts`). */
export function businessTimeZone(): string {
  return process.env.TZ ?? 'UTC'
}

/**
 * Convierte una columna `timestamp` (guardada en UTC, sin zona) a la hora local del
 * negocio. Hace falta el doble `AT TIME ZONE`: con uno solo Postgres interpreta el
 * valor como si ya fuera hora local y desplaza los eventos nocturnos al día siguiente.
 */
export function toBusinessTime(column: string): Prisma.Sql {
  return Prisma.sql`((${Prisma.raw(column)} AT TIME ZONE 'UTC') AT TIME ZONE ${businessTimeZone()})`
}

const BUCKET_SQL: Record<ChartGranularity, { unit: string; format: string }> = {
  hour: { unit: 'hour', format: 'YYYY-MM-DD"T"HH24' },
  day: { unit: 'day', format: 'YYYY-MM-DD' },
  week: { unit: 'week', format: 'YYYY-MM-DD' },
}

/** Clave de la barra del gráfico (mismo formato que `chartBucketKeys`). */
export function bucketKey(column: string, granularity: ChartGranularity): Prisma.Sql {
  const { unit, format } = BUCKET_SQL[granularity]
  return Prisma.sql`TO_CHAR(DATE_TRUNC(${unit}, ${toBusinessTime(column)}), ${format})`
}
