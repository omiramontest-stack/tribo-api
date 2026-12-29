/**
 * Tests — Support mode
 *
 * Invariantes de seguridad:
 *   - Solo empleados activos pueden iniciar sesiones; nunca como sí mismos ni como otro empleado.
 *   - El modo `full` solo lo inicia un superadmin; se exige motivo.
 *   - El token se guarda hasheado; sesiones expiradas/terminadas no se resuelven.
 *   - La política bloquea escrituras en solo lectura, acciones sensibles y otras organizaciones.
 */
import { describe, it, expect, mock } from 'bun:test'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import { supportSessionPlugin, SUPPORT_COOKIE } from '../http/plugins/supportSession.js'
import { authenticate } from '../http/middlewares/authenticate.js'
import { evaluateSupportAccess } from '../domain/support/SupportAccessPolicy.js'
import type { SupportSession, PlatformStaff } from '../domain/support/entities/SupportSession.js'
import type { SupportRepository } from '../domain/support/repository/SupportRepository.js'
import type { OrganizationRepository } from '../domain/organization/repository/OrganizationRepository.js'
import { StartSupportSessionUseCase } from '../application/support/useCases/StartSupportSessionUseCase.js'
import { ResolveSupportSessionUseCase } from '../application/support/useCases/ResolveSupportSessionUseCase.js'
import { EndSupportSessionUseCase } from '../application/support/useCases/EndSupportSessionUseCase.js'
import { SwitchSupportOrganizationUseCase } from '../application/support/useCases/SwitchSupportOrganizationUseCase.js'
import { GetSupportContextUseCase } from '../application/support/useCases/GetSupportContextUseCase.js'
import { GetOrganizationSupportAccessUseCase } from '../application/support/useCases/GetOrganizationSupportAccessUseCase.js'
import { UpdateOrganizationSupportAccessUseCase } from '../application/support/useCases/UpdateOrganizationSupportAccessUseCase.js'
import { getSupportActorId, runAsSupportActor } from '../infrastructure/support/supportActorContext.js'
import { hashSupportToken } from '../application/support/supportToken.js'
import { AppError } from '../application/common/AppError.js'

const NOW = new Date('2026-12-05T12:00:00Z')

function makeSession(override: Partial<SupportSession> = {}): SupportSession {
  return {
    id: 'sess-1',
    staffAdminId: 'staff-1',
    staffEmail: 'soporte@tribo.mx',
    targetAdminId: 'customer-1',
    targetEmail: 'cliente@gmail.com',
    targetEmailVerified: true,
    organizationId: 'org-1',
    organizationName: 'La Tres 65',
    mode: 'read_only',
    reason: 'Ticket #123: no ve sus pases',
    startedAt: NOW.toISOString(),
    expiresAt: new Date(NOW.getTime() + 45 * 60_000).toISOString(),
    endedAt: null,
    ...override,
  }
}

const staff = (adminId: string, role: PlatformStaff['role'] = 'support'): PlatformStaff => ({ adminId, email: `${adminId}@tribo.mx`, role })

function makeSupportRepo(override: Partial<SupportRepository> = {}): SupportRepository {
  return {
    findActiveStaff: mock(async (id: string) => (id === 'staff-1' ? staff('staff-1') : null)),
    searchCustomers: mock(async () => []),
    createSession: mock(async (data) => makeSession({ mode: data.mode, reason: data.reason, expiresAt: data.expiresAt.toISOString() })),
    findSessionByTokenHash: mock(async () => null),
    endSession: mock(async () => {}),
    logAccess: mock(async () => {}),
    isSupportAccessAllowed: mock(async () => true),
    setSupportAccessAllowed: mock(async () => {}),
    endActiveSessionsByOrganization: mock(async () => {}),
    listSessionsByOrganization: mock(async () => []),
    ...override,
  }
}

function makeOrgRepo(isMember = true, role: 'owner' | 'admin' | 'staff' | null = 'owner'): OrganizationRepository {
  return {
    isMember: mock(async () => isMember),
    getMemberRole: mock(async () => role),
  } as unknown as OrganizationRepository
}

const validDto = {
  staffAdminId: 'staff-1',
  targetAdminId: 'customer-1',
  organizationId: 'org-1',
  reason: 'Ticket #123: no ve sus pases',
  mode: 'read_only' as const,
}

async function expectAppError(promise: Promise<unknown>, code: string) {
  try {
    await promise
    throw new Error('expected AppError')
  } catch (e) {
    expect(e).toBeInstanceOf(AppError)
    expect((e as AppError).code).toBe(code)
  }
}

describe('evaluateSupportAccess', () => {
  const ro = makeSession()
  const full = makeSession({ mode: 'full' })

  it('allows reads within the session organization', () => {
    expect(evaluateSupportAccess(ro, { method: 'GET', route: '/organizations/:orgId/wallets', params: { orgId: 'org-1' } }).allowed).toBe(true)
    expect(evaluateSupportAccess(ro, { method: 'GET', route: '/auth/me', params: {} }).allowed).toBe(true)
  })

  it('blocks writes in read-only mode', () => {
    const d = evaluateSupportAccess(ro, { method: 'PATCH', route: '/passes/:token', params: { token: 't' } })
    expect(d).toMatchObject({ allowed: false, code: 'SUPPORT_READ_ONLY' })
  })

  it('allows regular writes in full mode', () => {
    expect(evaluateSupportAccess(full, { method: 'PATCH', route: '/passes/:token', params: { token: 't' } }).allowed).toBe(true)
  })

  it('blocks sensitive actions even in full mode', () => {
    const routes: Array<[string, string]> = [
      ['POST', '/auth/logout'],
      ['POST', '/auth/switch-org'],
      ['PATCH', '/auth/password'],
      ['PATCH', '/auth/email'],
      ['POST', '/billing/checkout'],
      ['POST', '/organizations'],
      ['DELETE', '/organizations/:id/members/:memberId'],
      ['POST', '/organizations/:id/whatsapp/connect'],
      ['POST', '/support/sessions'],
      ['GET', '/support/customers'],
    ]
    for (const [method, route] of routes) {
      const d = evaluateSupportAccess(full, { method, route, params: { id: 'org-1' } })
      expect(d).toMatchObject({ allowed: false, code: 'SUPPORT_FORBIDDEN_ACTION' })
    }
  })

  it('always allows refreshing the staff session and ending support mode', () => {
    expect(evaluateSupportAccess(ro, { method: 'POST', route: '/auth/refresh', params: {} }).allowed).toBe(true)
    expect(evaluateSupportAccess(ro, { method: 'DELETE', route: '/support/sessions/current', params: {} }).allowed).toBe(true)
  })

  it('lets read-only sessions switch to another business of the customer (validated by the use case)', () => {
    expect(evaluateSupportAccess(ro, { method: 'POST', route: '/support/sessions/current/organization', params: {} }).allowed).toBe(true)
    // Iniciar otra sesión anidada sigue bloqueado.
    expect(evaluateSupportAccess(ro, { method: 'POST', route: '/support/sessions', params: {} }).allowed).toBe(false)
  })

  it('blocks access to other organizations of the customer', () => {
    expect(evaluateSupportAccess(ro, { method: 'GET', route: '/organizations/:orgId/analytics', params: { orgId: 'org-2' } }))
      .toMatchObject({ allowed: false, code: 'SUPPORT_ORG_SCOPE' })
    expect(evaluateSupportAccess(ro, { method: 'GET', route: '/organizations/:id/members', params: { id: 'org-2' } }))
      .toMatchObject({ allowed: false, code: 'SUPPORT_ORG_SCOPE' })
  })
})

describe('StartSupportSessionUseCase', () => {
  it('creates a read-only session and stores only the token hash', async () => {
    const repo = makeSupportRepo()
    const useCase = new StartSupportSessionUseCase(repo, makeOrgRepo(), () => NOW)

    const { session, token } = await useCase.run(validDto)

    expect(token.length).toBeGreaterThanOrEqual(43)
    const created = (repo.createSession as ReturnType<typeof mock>).mock.calls[0][0]
    expect(created.tokenHash).toBe(hashSupportToken(token))
    expect(created).not.toHaveProperty('token')
    expect(created.expiresAt.getTime()).toBe(NOW.getTime() + 45 * 60_000)
    expect(session.mode).toBe('read_only')
  })

  it('rejects non-staff', async () => {
    const useCase = new StartSupportSessionUseCase(makeSupportRepo(), makeOrgRepo(), () => NOW)
    await expectAppError(useCase.run({ ...validDto, staffAdminId: 'customer-2' }), 'NOT_PLATFORM_STAFF')
  })

  it('requires a meaningful reason', async () => {
    const useCase = new StartSupportSessionUseCase(makeSupportRepo(), makeOrgRepo(), () => NOW)
    await expectAppError(useCase.run({ ...validDto, reason: '   ayuda  ' }), 'SUPPORT_REASON_REQUIRED')
  })

  it('only lets superadmins start full-access sessions', async () => {
    const useCase = new StartSupportSessionUseCase(makeSupportRepo(), makeOrgRepo(), () => NOW)
    await expectAppError(useCase.run({ ...validDto, mode: 'full' }), 'SUPPORT_MODE_NOT_ALLOWED')

    const superRepo = makeSupportRepo({ findActiveStaff: mock(async (id: string) => (id === 'staff-1' ? staff('staff-1', 'superadmin') : null)) })
    const { session } = await new StartSupportSessionUseCase(superRepo, makeOrgRepo(), () => NOW).run({ ...validDto, mode: 'full' })
    expect(session.mode).toBe('full')
  })

  it('cannot target yourself or other staff', async () => {
    const repo = makeSupportRepo({ findActiveStaff: mock(async (id: string) => staff(id)) })
    const useCase = new StartSupportSessionUseCase(repo, makeOrgRepo(), () => NOW)
    await expectAppError(useCase.run({ ...validDto, targetAdminId: 'staff-1' }), 'INVALID_SUPPORT_TARGET')
    await expectAppError(useCase.run({ ...validDto, targetAdminId: 'staff-2' }), 'INVALID_SUPPORT_TARGET')
  })

  it('requires the customer to belong to the organization', async () => {
    const useCase = new StartSupportSessionUseCase(makeSupportRepo(), makeOrgRepo(false), () => NOW)
    await expectAppError(useCase.run(validDto), 'NOT_FOUND')
  })

  it('respects organizations that disabled support access', async () => {
    const repo = makeSupportRepo({ isSupportAccessAllowed: mock(async () => false) })
    const useCase = new StartSupportSessionUseCase(repo, makeOrgRepo(), () => NOW)
    await expectAppError(useCase.run(validDto), 'SUPPORT_ACCESS_DISABLED')
    expect(repo.createSession).not.toHaveBeenCalled()
  })
})

describe('SwitchSupportOrganizationUseCase', () => {
  const TOKEN = 'current-token'
  const active = makeSession()
  const repoWith = (session: SupportSession | null, override: Partial<SupportRepository> = {}) =>
    makeSupportRepo({
      findSessionByTokenHash: mock(async (hash: string) => (hash === hashSupportToken(TOKEN) ? session : null)),
      createSession: mock(async (data) => makeSession({
        id: 'sess-2', organizationId: data.organizationId, mode: data.mode, reason: data.reason, expiresAt: data.expiresAt.toISOString(),
      })),
      ...override,
    })

  it('moves to the other business in a new session with the same staff, customer, mode, reason and expiry', async () => {
    const repo = repoWith(active)
    const { session, token } = await new SwitchSupportOrganizationUseCase(repo, makeOrgRepo(), () => NOW)
      .run({ token: TOKEN, organizationId: 'org-2' })

    expect(session.organizationId).toBe('org-2')
    expect(token).not.toBe(TOKEN)
    const created = (repo.createSession as ReturnType<typeof mock>).mock.calls[0][0]
    expect(created).toMatchObject({
      staffAdminId: active.staffAdminId,
      targetAdminId: active.targetAdminId,
      mode: active.mode,
      reason: active.reason,
      tokenHash: hashSupportToken(token),
    })
    expect(created.expiresAt.toISOString()).toBe(active.expiresAt)
    expect(repo.endSession).toHaveBeenCalledWith(active.id, NOW)
  })

  it('is a no-op for the current business', async () => {
    const repo = repoWith(active)
    const result = await new SwitchSupportOrganizationUseCase(repo, makeOrgRepo(), () => NOW)
      .run({ token: TOKEN, organizationId: active.organizationId })
    expect(result).toEqual({ session: active, token: TOKEN })
    expect(repo.createSession).not.toHaveBeenCalled()
    expect(repo.endSession).not.toHaveBeenCalled()
  })

  it('rejects expired or ended sessions', async () => {
    const ended = repoWith(makeSession({ endedAt: NOW.toISOString() }))
    await expectAppError(new SwitchSupportOrganizationUseCase(ended, makeOrgRepo(), () => NOW).run({ token: TOKEN, organizationId: 'org-2' }), 'SUPPORT_SESSION_EXPIRED')
    await expectAppError(new SwitchSupportOrganizationUseCase(repoWith(null), makeOrgRepo(), () => NOW).run({ token: TOKEN, organizationId: 'org-2' }), 'SUPPORT_SESSION_EXPIRED')
  })

  it('only switches to businesses of the same customer that allow support', async () => {
    await expectAppError(new SwitchSupportOrganizationUseCase(repoWith(active), makeOrgRepo(false), () => NOW).run({ token: TOKEN, organizationId: 'org-2' }), 'NOT_FOUND')
    const disabled = repoWith(active, { isSupportAccessAllowed: mock(async () => false) })
    await expectAppError(new SwitchSupportOrganizationUseCase(disabled, makeOrgRepo(), () => NOW).run({ token: TOKEN, organizationId: 'org-2' }), 'SUPPORT_ACCESS_DISABLED')
    expect(disabled.endSession).not.toHaveBeenCalled()
  })

  it('stops staff whose access was revoked mid-session', async () => {
    const revoked = repoWith(active, { findActiveStaff: mock(async () => null) })
    await expectAppError(new SwitchSupportOrganizationUseCase(revoked, makeOrgRepo(), () => NOW).run({ token: TOKEN, organizationId: 'org-2' }), 'NOT_PLATFORM_STAFF')
  })
})

describe('Organization support access (customer side)', () => {
  it('lets any member see the access history', async () => {
    const repo = makeSupportRepo()
    const result = await new GetOrganizationSupportAccessUseCase(repo, makeOrgRepo(true, 'staff'))
      .run({ requestingAdminId: 'customer-1', organizationId: 'org-1' })
    expect(result).toEqual({ allowSupportAccess: true, canManage: false, sessions: [] })

    const owner = await new GetOrganizationSupportAccessUseCase(repo, makeOrgRepo(true, 'owner'))
      .run({ requestingAdminId: 'customer-1', organizationId: 'org-1' })
    expect(owner.canManage).toBe(true)
  })

  it('hides the history from non-members', async () => {
    const useCase = new GetOrganizationSupportAccessUseCase(makeSupportRepo(), makeOrgRepo(false, null))
    await expectAppError(useCase.run({ requestingAdminId: 'x', organizationId: 'org-1' }), 'FORBIDDEN')
  })

  it('only owners/admins can toggle access; revoking ends active sessions', async () => {
    const repo = makeSupportRepo()
    await new UpdateOrganizationSupportAccessUseCase(repo, makeOrgRepo(true, 'admin'), () => NOW)
      .run({ requestingAdminId: 'customer-1', organizationId: 'org-1', allowed: false })
    expect(repo.setSupportAccessAllowed).toHaveBeenCalledWith('org-1', false)
    expect(repo.endActiveSessionsByOrganization).toHaveBeenCalledWith('org-1', NOW)

    const staffUseCase = new UpdateOrganizationSupportAccessUseCase(makeSupportRepo(), makeOrgRepo(true, 'staff'), () => NOW)
    await expectAppError(staffUseCase.run({ requestingAdminId: 'customer-1', organizationId: 'org-1', allowed: false }), 'FORBIDDEN')
  })

  it('does not end sessions when re-enabling access', async () => {
    const repo = makeSupportRepo()
    await new UpdateOrganizationSupportAccessUseCase(repo, makeOrgRepo(true, 'owner'), () => NOW)
      .run({ requestingAdminId: 'customer-1', organizationId: 'org-1', allowed: true })
    expect(repo.endActiveSessionsByOrganization).not.toHaveBeenCalled()
  })

  it('blocks staff from changing the consent during a support session', () => {
    const d = evaluateSupportAccess(makeSession({ mode: 'full' }), { method: 'PATCH', route: '/organizations/:id/support-access', params: { id: 'org-1' } })
    expect(d).toMatchObject({ allowed: false, code: 'SUPPORT_FORBIDDEN_ACTION' })
  })
})

describe('supportSessionPlugin (HTTP)', () => {
  async function buildTestApp() {
    const app = Fastify()
    await app.register(cookie)
    const recorded: unknown[] = []
    await app.register(supportSessionPlugin({
      resolveSession: async (token) => (token === 'valid' ? makeSession() : null),
      recordAccess: async (entry) => { recorded.push(entry) },
    }))
    app.get('/organizations/:orgId/whoami', { preHandler: authenticate }, async (request) => {
      await new Promise((r) => setTimeout(r, 1))
      return { adminId: request.admin.adminId, actor: getSupportActorId() }
    })
    app.patch('/organizations/:orgId/thing', { preHandler: authenticate }, async () => ({ ok: true }))
    await app.ready()
    return { app, recorded }
  }

  it('acts as the customer and propagates the staff actor through async handlers', async () => {
    const { app, recorded } = await buildTestApp()
    const res = await app.inject({ method: 'GET', url: '/organizations/org-1/whoami', cookies: { [SUPPORT_COOKIE]: 'valid' } })
    expect(res.json()).toEqual({ adminId: 'customer-1', actor: 'staff-1' })
    await new Promise((r) => setTimeout(r, 5))
    expect(recorded).toHaveLength(1)
  })

  it('enforces the policy before the handler runs', async () => {
    const { app } = await buildTestApp()
    const res = await app.inject({ method: 'PATCH', url: '/organizations/org-1/thing', cookies: { [SUPPORT_COOKIE]: 'valid' } })
    expect(res.statusCode).toBe(403)
    expect(res.json().error).toBe('SUPPORT_READ_ONLY')
  })

  it('returns SUPPORT_SESSION_EXPIRED and clears the cookie for dead sessions', async () => {
    const { app } = await buildTestApp()
    const res = await app.inject({ method: 'GET', url: '/organizations/org-1/whoami', cookies: { [SUPPORT_COOKIE]: 'expired' } })
    expect(res.statusCode).toBe(401)
    expect(res.json().error).toBe('SUPPORT_SESSION_EXPIRED')
    expect(String(res.headers['set-cookie'])).toContain(`${SUPPORT_COOKIE}=;`)
  })
})

describe('supportActorContext', () => {
  it('exposes the staff id only inside the support request context', async () => {
    expect(getSupportActorId()).toBeNull()
    await runAsSupportActor('staff-1', async () => {
      await Promise.resolve()
      expect(getSupportActorId()).toBe('staff-1')
    })
    expect(getSupportActorId()).toBeNull()
  })
})

describe('ResolveSupportSessionUseCase / EndSupportSessionUseCase', () => {
  it('resolves an active session by token hash', async () => {
    const repo = makeSupportRepo({ findSessionByTokenHash: mock(async (h: string) => (h === hashSupportToken('tok') ? makeSession() : null)) })
    expect(await new ResolveSupportSessionUseCase(repo, () => NOW).run('tok')).not.toBeNull()
    expect(await new ResolveSupportSessionUseCase(repo, () => NOW).run('other')).toBeNull()
  })

  it('does not resolve expired or ended sessions', async () => {
    const expired = makeSupportRepo({ findSessionByTokenHash: mock(async () => makeSession({ expiresAt: new Date(NOW.getTime() - 1).toISOString() })) })
    const ended = makeSupportRepo({ findSessionByTokenHash: mock(async () => makeSession({ endedAt: NOW.toISOString() })) })
    expect(await new ResolveSupportSessionUseCase(expired, () => NOW).run('tok')).toBeNull()
    expect(await new ResolveSupportSessionUseCase(ended, () => NOW).run('tok')).toBeNull()
  })

  it('ends an active session and is idempotent', async () => {
    const repo = makeSupportRepo({ findSessionByTokenHash: mock(async () => makeSession()) })
    await new EndSupportSessionUseCase(repo, () => NOW).run('tok')
    expect(repo.endSession).toHaveBeenCalledWith('sess-1', NOW)

    const none = makeSupportRepo()
    await new EndSupportSessionUseCase(none, () => NOW).run('tok')
    expect(none.endSession).not.toHaveBeenCalled()
  })
})

describe('GetSupportContextUseCase', () => {
  it('reports the real staff identity while impersonating', async () => {
    const repo = makeSupportRepo()
    const ctx = await new GetSupportContextUseCase(repo).run({ adminId: 'customer-1', activeSession: makeSession() })
    expect(ctx.staffRole).toBe('support')
    expect(repo.findActiveStaff).toHaveBeenCalledWith('staff-1')
  })

  it('reports non-staff for regular customers', async () => {
    const ctx = await new GetSupportContextUseCase(makeSupportRepo()).run({ adminId: 'customer-1', activeSession: null })
    expect(ctx).toEqual({ staffRole: null, session: null })
  })
})
