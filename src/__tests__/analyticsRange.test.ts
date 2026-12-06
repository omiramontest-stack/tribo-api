/**
 * Tests — rango de fechas de la analítica (presets y personalizado).
 */
import { describe, it, expect } from 'bun:test'
import {
  customRange, presetRange, rangeDayKeys, parseDateKey, toDateKey,
  InvalidAnalyticsRangeError, MAX_CUSTOM_RANGE_DAYS,
} from '../domain/analytics/AnalyticsRange.js'

const now = new Date(2026, 11, 6, 15, 30) // 6 dic 2026, 15:30 local

describe('AnalyticsRange', () => {
  it('preset "7d" = last 7 calendar days including today', () => {
    const range = presetRange('7d', now)
    expect(rangeDayKeys(range)).toEqual([
      '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
    ])
    expect(range.to).toEqual(new Date(2026, 11, 7))
  })

  it('custom range is inclusive on both ends', () => {
    const range = customRange('2026-11-01', '2026-11-03', now)
    expect(rangeDayKeys(range)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03'])
    expect(range.from).toEqual(new Date(2026, 10, 1))
    expect(range.to).toEqual(new Date(2026, 10, 4))
    expect(rangeDayKeys(customRange('2026-12-06', '2026-12-06', now))).toEqual(['2026-12-06'])
  })

  it('rejects invalid, reversed, future or too long ranges', () => {
    expect(() => customRange('2026-02-30', '2026-03-01', now)).toThrow(InvalidAnalyticsRangeError)
    expect(() => customRange('bad', '2026-03-01', now)).toThrow(InvalidAnalyticsRangeError)
    expect(() => customRange('2026-12-05', '2026-12-01', now)).toThrow('posterior')
    expect(() => customRange('2026-12-10', '2026-12-12', now)).toThrow('futuro')
    expect(() => customRange('2024-01-01', '2026-12-01', now)).toThrow(`${MAX_CUSTOM_RANGE_DAYS} días`)
  })

  it('date keys round-trip', () => {
    expect(toDateKey(parseDateKey('2026-01-09')!)).toBe('2026-01-09')
    expect(parseDateKey('2026-13-01')).toBeNull()
  })
})
