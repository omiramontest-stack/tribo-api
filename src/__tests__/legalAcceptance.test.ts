/**
 * Tests — evidencia de aceptación de Términos y Aviso de Privacidad al crear la cuenta.
 */
import { describe, it, expect, mock } from 'bun:test'
import { RegisterUseCase } from '../application/auth/useCases/RegisterUseCase.js'
import { GoogleAuthUseCase } from '../application/auth/useCases/GoogleAuthUseCase.js'
import { CURRENT_LEGAL_VERSION } from '../domain/legal/legalVersion.js'

function repo() {
  return {
    findByEmail: mock(async () => null),
    findByGoogleId: mock(async () => null),
    create: mock(async (data: { email: string }) => ({ id: 'a1', email: data.email, emailVerified: false })),
  }
}

describe('legal acceptance', () => {
  it('records the version accepted in the sign-up form', async () => {
    const r = repo()
    await new RegisterUseCase(r as never).run({ email: 'a@b.mx', password: 'secret123', acceptedLegalVersion: CURRENT_LEGAL_VERSION })
    const data = r.create.mock.calls[0][0] as { legalAcceptance?: { version: string; acceptedAt: Date } }
    expect(data.legalAcceptance?.version).toBe(CURRENT_LEGAL_VERSION)
    expect(data.legalAcceptance?.acceptedAt).toBeInstanceOf(Date)
  })

  it('keeps older clients working without recording acceptance', async () => {
    const r = repo()
    await new RegisterUseCase(r as never).run({ email: 'a@b.mx', password: 'secret123' })
    expect((r.create.mock.calls[0][0] as { legalAcceptance?: unknown }).legalAcceptance).toBeUndefined()
  })

  it('records the current version for new Google accounts (clickwrap)', async () => {
    const r = repo()
    await new GoogleAuthUseCase(r as never).run({ googleId: 'g1', email: 'a@b.mx', name: 'A' })
    expect((r.create.mock.calls[0][0] as { legalAcceptance?: { version: string } }).legalAcceptance?.version).toBe(CURRENT_LEGAL_VERSION)
  })
})
