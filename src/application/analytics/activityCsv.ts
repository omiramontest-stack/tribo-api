import type { ActivityEntry, ActivityActor } from '../../domain/analytics/entities/ActivityEntry.js'
import { describeActivity } from '../../domain/analytics/activityDescription.js'
import { BUSINESS_LOCALE, BUSINESS_TIME_ZONE } from '../../domain/analytics/businessTimeZone.js'

/** BOM UTF-8: Excel abre los acentos correctamente. */
const UTF8_BOM = '﻿'
const LINE_BREAK = '\r\n'
/**
 * Caracteres con los que una celda se interpretaría como fórmula en Excel/Sheets
 * (CSV injection, OWASP). Esas celdas se anteponen con un apóstrofo.
 */
const FORMULA_TRIGGERS = ['=', '+', '-', '@', '\t', '\r']

const HEADERS = ['Fecha', 'Evento', 'Detalle', 'Cliente', 'Wallet', 'Nivel', 'Realizado por'] as const

const dateFormatter = new Intl.DateTimeFormat(BUSINESS_LOCALE, {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
})

export function escapeCsvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value)
  if (FORMULA_TRIGGERS.some(trigger => text.startsWith(trigger))) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function describeActor(actor: ActivityActor): string {
  if (actor.kind === 'system') return 'Sistema'
  if (actor.kind === 'support') return `Soporte Tribo${actor.email ? ` (${actor.email})` : ''}`
  return actor.email ?? 'Miembro del equipo'
}

export function activityToCsv(entries: ActivityEntry[]): string {
  const rows = entries.map(entry => {
    const { title, detail } = describeActivity(entry.type, entry.metadata)
    return [
      dateFormatter.format(new Date(entry.createdAt)),
      title,
      detail,
      `${entry.customerFirstName} ${entry.customerLastName}`.trim(),
      entry.walletName,
      entry.tierLevel,
      describeActor(entry.actor),
    ].map(escapeCsvCell).join(',')
  })
  return UTF8_BOM + [HEADERS.map(escapeCsvCell).join(','), ...rows].join(LINE_BREAK) + LINE_BREAK
}
