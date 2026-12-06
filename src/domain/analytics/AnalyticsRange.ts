/**
 * Rango de fechas de la analítica: [from, to) en días calendario de la zona horaria del
 * negocio (la del servidor, ver `tzDate.ts`). Se arma desde un preset ("7d"…) o desde
 * fechas elegidas por el usuario (YYYY-MM-DD, ambas inclusivas).
 */
export interface AnalyticsRange {
  from: Date
  /** Exclusivo: medianoche del día siguiente al último día incluido. */
  to: Date
}

export const ANALYTICS_PRESET_DAYS = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 } as const
export type AnalyticsPreset = keyof typeof ANALYTICS_PRESET_DAYS

/** Rango personalizado máximo (un año, contando bisiesto). */
export const MAX_CUSTOM_RANGE_DAYS = 366

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_OFFSET = 1

export class InvalidAnalyticsRangeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidAnalyticsRangeError'
  }
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date: Date, days: number): Date {
  // Por calendario (no por milisegundos) para no desfasarse si la zona tiene horario de verano.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

/** "2026-12-06" → medianoche local de ese día; `null` si no es una fecha real. */
export function parseDateKey(key: string): Date | null {
  const match = DATE_KEY_PATTERN.exec(key)
  if (!match) return null
  const [, y, m, d] = match.map(Number)
  const date = new Date(y, m - MONTH_OFFSET, d)
  const isRealDate = date.getFullYear() === y && date.getMonth() === m - MONTH_OFFSET && date.getDate() === d
  return isRealDate ? date : null
}

export function toDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + MONTH_OFFSET)}-${pad(date.getDate())}`
}

/** Últimos N días incluyendo hoy. */
export function presetRange(preset: AnalyticsPreset, now: Date = new Date()): AnalyticsRange {
  const tomorrow = addDays(startOfLocalDay(now), 1)
  return { from: addDays(tomorrow, -ANALYTICS_PRESET_DAYS[preset]), to: tomorrow }
}

/** Rango elegido por el usuario (ambas fechas inclusivas). */
export function customRange(fromKey: string, toKey: string, now: Date = new Date()): AnalyticsRange {
  const from = parseDateKey(fromKey)
  const toDay = parseDateKey(toKey)
  if (!from || !toDay) throw new InvalidAnalyticsRangeError('Fechas inválidas (usa AAAA-MM-DD)')
  if (from > toDay) throw new InvalidAnalyticsRangeError('La fecha inicial es posterior a la final')
  if (from > startOfLocalDay(now)) throw new InvalidAnalyticsRangeError('El rango no puede empezar en el futuro')

  const range = { from, to: addDays(toDay, 1) }
  if (rangeDayCount(range) > MAX_CUSTOM_RANGE_DAYS) {
    throw new InvalidAnalyticsRangeError(`El rango máximo es de ${MAX_CUSTOM_RANGE_DAYS} días`)
  }
  return range
}

export function rangeDayKeys(range: AnalyticsRange): string[] {
  const keys: string[] = []
  for (let day = range.from; day < range.to; day = addDays(day, 1)) keys.push(toDateKey(day))
  return keys
}

export function rangeDayCount(range: AnalyticsRange): number {
  return rangeDayKeys(range).length
}

// ── Granularidad del gráfico y periodo anterior ─────────────────────────────

export type ChartGranularity = 'hour' | 'day' | 'week'

/** Hasta este número de días el gráfico es diario; arriba se agrupa por semana. */
export const MAX_DAILY_CHART_DAYS = 92
const HOURS_PER_DAY = 24
const DAYS_PER_WEEK = 7
/** `getDay()` devuelve 0 para domingo; la semana del negocio empieza en lunes. */
const SUNDAY = 0
const MONDAY_OFFSET_FROM_SUNDAY = 6

/** Un solo día → por hora; hasta ~3 meses → por día; más → por semana. */
export function chartGranularity(range: AnalyticsRange): ChartGranularity {
  const days = rangeDayCount(range)
  if (days <= 1) return 'hour'
  return days <= MAX_DAILY_CHART_DAYS ? 'day' : 'week'
}

function startOfWeek(date: Date): Date {
  const back = date.getDay() === SUNDAY ? MONDAY_OFFSET_FROM_SUNDAY : date.getDay() - 1
  return addDays(date, -back)
}

/**
 * Claves de cada barra del gráfico, en el mismo formato que produce SQL:
 * hora "AAAA-MM-DDTHH", día "AAAA-MM-DD", semana = lunes "AAAA-MM-DD".
 */
export function chartBucketKeys(range: AnalyticsRange, granularity: ChartGranularity): string[] {
  if (granularity === 'day') return rangeDayKeys(range)
  if (granularity === 'week') {
    const keys: string[] = []
    for (let week = startOfWeek(range.from); week < range.to; week = addDays(week, DAYS_PER_WEEK)) keys.push(toDateKey(week))
    return keys
  }
  const keys: string[] = []
  for (const day of rangeDayKeys(range)) {
    for (let hour = 0; hour < HOURS_PER_DAY; hour++) keys.push(`${day}T${String(hour).padStart(2, '0')}`)
  }
  return keys
}

/** Periodo inmediatamente anterior con el mismo número de días (para comparar). */
export function previousRange(range: AnalyticsRange): AnalyticsRange {
  return { from: addDays(range.from, -rangeDayCount(range)), to: range.from }
}
