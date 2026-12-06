/**
 * Preferencias de la analítica de un miembro: qué secciones opcionales agregó (en orden)
 * y si compara contra el periodo anterior. Por defecto nada cambia: vista clásica.
 *
 * Los ids de sección son del panel; la API solo valida la forma para no acoplarse a la UI.
 */
export interface AnalyticsLayout {
  widgets: string[]
  compareWithPrevious: boolean
}

export const DEFAULT_ANALYTICS_LAYOUT: AnalyticsLayout = { widgets: [], compareWithPrevious: false }

export const MAX_LAYOUT_WIDGETS = 20
export const WIDGET_ID_MAX_LENGTH = 40
export const WIDGET_ID_PATTERN = /^[a-zA-Z][\w-]*$/

/** Normaliza datos guardados: descarta valores inválidos y duplicados. */
export function sanitizeAnalyticsLayout(raw: unknown): AnalyticsLayout {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ANALYTICS_LAYOUT }
  const value = raw as Partial<Record<keyof AnalyticsLayout, unknown>>
  const widgets = Array.isArray(value.widgets)
    ? [...new Set(value.widgets.filter((w): w is string =>
        typeof w === 'string' && w.length <= WIDGET_ID_MAX_LENGTH && WIDGET_ID_PATTERN.test(w)))].slice(0, MAX_LAYOUT_WIDGETS)
    : []
  return { widgets, compareWithPrevious: value.compareWithPrevious === true }
}
