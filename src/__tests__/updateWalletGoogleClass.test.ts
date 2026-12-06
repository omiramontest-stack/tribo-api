/**
 * Tests — UpdateWalletUseCase propaga el diseño a la LoyaltyClass de Google.
 *
 * En Google Wallet el logo, nombre y color de fondo viven en la clase, no en cada
 * objeto. Si al editar la wallet solo se actualizan los objetos, el logo nuevo
 * nunca aparece. La clase debe re-enviarse con las geofences activas para no
 * borrar sus locations.
 */
import { describe, it, expect, mock } from 'bun:test'

const updateGoogleWalletClass = mock(async () => {})
const updateGoogleWalletObject = mock(async () => {})
mock.module('../infrastructure/google/GoogleWalletService.js', () => ({ updateGoogleWalletClass, updateGoogleWalletObject }))
mock.module('../infrastructure/apple/ApnsService.js', () => ({ sendPassUpdateNotification: mock(async () => {}) }))

const { UpdateWalletUseCase } = await import('../application/wallet/useCases/UpdateWalletUseCase.js')

const wallet = {
  id: 'w-1',
  organizationId: 'org-1',
  type: 'stamps',
  businessName: 'La Tres 65',
  logoUrl: 'https://old/logo.png',
  primaryColor: '#1B3A2D',
  accentColor: '#F5A623',
  description: '',
  rules: { type: 'stamps' },
  businessRules: null,
  theme: null,
}
const geofences = [{ id: 'g-1', walletId: 'w-1' }]

function build(passes: unknown[]) {
  const walletRepo = { findById: mock(async () => wallet), update: mock(async (w: unknown) => w) }
  const tierRepo = { findByWalletId: mock(async () => []) }
  const passRepo = {
    touchAllByWalletId: mock(async () => {}),
    findAllByWalletId: mock(async () => passes),
    findAllPushTokensByWalletId: mock(async () => []),
  }
  const orgRepo = { getMemberRole: mock(async () => 'owner') }
  const branding = { resolve: mock(async () => null) }
  const geofenceRepo = { findActiveByWalletId: mock(async () => geofences) }
  return new UpdateWalletUseCase(
    walletRepo as never, tierRepo as never, passRepo as never, orgRepo as never, branding as never, geofenceRepo as never,
  )
}

const flush = () => new Promise((r) => setTimeout(r, 10))

describe('UpdateWalletUseCase → Google LoyaltyClass', () => {
  it('re-sends the class with the new logo and active geofences', async () => {
    updateGoogleWalletClass.mockClear()
    await build([{ id: 'p-1', data: { type: 'stamps' } }])
      .run({ id: 'w-1', organizationId: 'org-1', adminId: 'a-1', logoUrl: 'https://new/logo.png' })
    await flush()

    expect(updateGoogleWalletClass).toHaveBeenCalledTimes(1)
    const [sentWallet, sentGeofences] = updateGoogleWalletClass.mock.calls[0] as unknown as [{ logoUrl: string }, unknown[]]
    expect(sentWallet.logoUrl).toBe('https://new/logo.png')
    expect(sentGeofences).toBe(geofences)
  })

  it('does not touch the class when only the rules change', async () => {
    updateGoogleWalletClass.mockClear()
    await build([{ id: 'p-1', data: { type: 'stamps' } }])
      .run({ id: 'w-1', organizationId: 'org-1', adminId: 'a-1', rules: { type: 'stamps' } as never })
    await flush()
    expect(updateGoogleWalletClass).not.toHaveBeenCalled()
  })

  it('skips Google when the wallet has no passes yet', async () => {
    updateGoogleWalletClass.mockClear()
    await build([]).run({ id: 'w-1', organizationId: 'org-1', adminId: 'a-1', logoUrl: 'https://new/logo.png' })
    await flush()
    expect(updateGoogleWalletClass).not.toHaveBeenCalled()
  })
})
