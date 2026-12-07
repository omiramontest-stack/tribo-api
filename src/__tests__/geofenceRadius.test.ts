/**
 * Tests — notificaciones por ubicación solo dentro del establecimiento (radio ≤ 20 m).
 */
import { describe, it, expect } from 'bun:test'
import { locationMaxDistance } from '../infrastructure/apple/builders/PassBuilder.js'
import { GEOFENCE_MAX_RADIUS_METERS, GEOFENCE_MIN_RADIUS_METERS } from '../domain/wallet/entities/Geofence.js'

describe('Apple maxDistance from geofences', () => {
  it('is omitted without active locations', () => {
    expect(locationMaxDistance([])).toBeNull()
  })

  it('uses the widest active radius', () => {
    expect(locationMaxDistance([{ radiusMeters: 12 }, { radiusMeters: 18 }])).toBe(18)
  })

  it('never exceeds 20 m nor goes below the GPS floor (legacy rows)', () => {
    expect(locationMaxDistance([{ radiusMeters: 100 }])).toBe(GEOFENCE_MAX_RADIUS_METERS)
    expect(locationMaxDistance([{ radiusMeters: 3 }])).toBe(GEOFENCE_MIN_RADIUS_METERS)
    expect(GEOFENCE_MAX_RADIUS_METERS).toBe(20)
  })
})
