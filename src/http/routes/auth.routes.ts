import jwt from 'jsonwebtoken'
import { OAuth2Client } from 'google-auth-library'
import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import type { LoginUseCase } from '../../application/auth/useCases/LoginUseCase.js'
import type { RegisterUseCase } from '../../application/auth/useCases/RegisterUseCase.js'
import type { GoogleAuthUseCase } from '../../application/auth/useCases/GoogleAuthUseCase.js'
import type { OnboardingUseCase } from '../../application/auth/useCases/OnboardingUseCase.js'
import type { SendVerificationEmailUseCase } from '../../application/auth/useCases/SendVerificationEmailUseCase.js'
import type { VerifyEmailUseCase } from '../../application/auth/useCases/VerifyEmailUseCase.js'
import type { RequestEmailChangeUseCase } from '../../application/auth/useCases/RequestEmailChangeUseCase.js'
import type { ConfirmEmailChangeUseCase } from '../../application/auth/useCases/ConfirmEmailChangeUseCase.js'
import type { ChangePasswordUseCase } from '../../application/auth/useCases/ChangePasswordUseCase.js'
import type { RequestPasswordResetUseCase } from '../../application/auth/useCases/RequestPasswordResetUseCase.js'
import type { ResetPasswordUseCase } from '../../application/auth/useCases/ResetPasswordUseCase.js'
import type { CreateSessionCodeUseCase } from '../../application/auth/useCases/CreateSessionCodeUseCase.js'
import type { ExchangeSessionCodeUseCase } from '../../application/auth/useCases/ExchangeSessionCodeUseCase.js'
import type { OrganizationRepository } from '../../domain/organization/repository/OrganizationRepository.js'
import type { AuthRepository } from '../../domain/auth/repository/AuthRepository.js'
import { authenticate } from '../middlewares/authenticate.js'
import { signTokens, COOKIE_OPTS, hashToken } from '../utils/tokens.js'
import { loginRateLimit, forgotPasswordRateLimit } from '../plugins/rateLimit.js'
import { LEGAL_VERSION_MAX_LENGTH } from '../../domain/legal/legalVersion.js'

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  // Opcional por compatibilidad con clientes previos; el front actual siempre lo envía.
  acceptedLegalVersion: z.string().max(LEGAL_VERSION_MAX_LENGTH).optional(),
})

const onboardingSchema = z.object({
  organizationName: z.string().min(1),
  industry: z.string().optional(),
  country: z.string().optional(),
  phone: z.string().optional(),
  logoUrl: z.string().url().optional(),
})

const switchOrgSchema = z.object({
  organizationId: z.string().min(1),
})

const changeEmailSchema = z.object({
  newEmail: z.string().email(),
})

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
})

const forgotPasswordSchema = z.object({
  email: z.string().email(),
})

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8),
})

export function authRoutes(
  loginUseCase: LoginUseCase,
  registerUseCase: RegisterUseCase,
  googleAuthUseCase: GoogleAuthUseCase,
  onboardingUseCase: OnboardingUseCase,
  orgRepository: OrganizationRepository,
  sendVerificationEmail: SendVerificationEmailUseCase,
  verifyEmail: VerifyEmailUseCase,
  requestEmailChange: RequestEmailChangeUseCase,
  confirmEmailChange: ConfirmEmailChangeUseCase,
  changePassword: ChangePasswordUseCase,
  requestPasswordReset: RequestPasswordResetUseCase,
  resetPassword: ResetPasswordUseCase,
  authRepository: AuthRepository,
  createSessionCode: CreateSessionCodeUseCase,
  exchangeSessionCode: ExchangeSessionCodeUseCase,
) {
  return async (app: FastifyInstance) => {
    app.post('/auth/register', async (request, reply) => {
      const body = registerSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      const admin = await registerUseCase.run(body.data)
      const { accessToken, refreshToken } = signTokens(admin.id, admin.email, undefined, admin.emailVerified)
      await authRepository.setRefreshTokenHash(admin.id, hashToken(refreshToken))

      reply
        .setCookie('access_token', accessToken, { ...COOKIE_OPTS, maxAge: 60 * 15 })
        .setCookie('refresh_token', refreshToken, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 })
        .code(201)
        .send({ admin, accessToken })
    })

    app.post('/auth/onboarding', { preHandler: authenticate }, async (request, reply) => {
      const body = onboardingSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      const organization = await onboardingUseCase.run({ adminId: request.admin.adminId, ...body.data })

      sendVerificationEmail.run({ adminId: request.admin.adminId, email: request.admin.email }).catch((err) => {
        app.log.error(err, 'Failed to send verification email after onboarding')
      })

      reply.code(201).send({ organization })
    })

    app.post('/auth/verify-email/:token', async (request, reply) => {
      const { token } = request.params as { token: string }

      const admin = await verifyEmail.run(token)
      const { accessToken, refreshToken } = signTokens(admin.id, admin.email, request.admin?.organizationId, true)
      await authRepository.setRefreshTokenHash(admin.id, hashToken(refreshToken))

      reply
        .setCookie('access_token', accessToken, { ...COOKIE_OPTS, maxAge: 60 * 15 })
        .setCookie('refresh_token', refreshToken, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 })
        .send({ ok: true, accessToken })
    })

    app.post('/auth/resend-verification', { preHandler: authenticate }, async (request, reply) => {
      await sendVerificationEmail.run({ adminId: request.admin.adminId, email: request.admin.email })
      reply.send({ ok: true })
    })

    app.patch('/auth/email', { preHandler: authenticate }, async (request, reply) => {
      const body = changeEmailSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      await requestEmailChange.run({ adminId: request.admin.adminId, newEmail: body.data.newEmail })
      reply.send({ ok: true })
    })

    app.post('/auth/confirm-email-change/:token', async (request, reply) => {
      const { token } = request.params as { token: string }

      const admin = await confirmEmailChange.run(token)
      const { accessToken, refreshToken } = signTokens(admin.id, admin.email, request.admin?.organizationId, true)
      await authRepository.setRefreshTokenHash(admin.id, hashToken(refreshToken))

      reply
        .setCookie('access_token', accessToken, { ...COOKIE_OPTS, maxAge: 60 * 15 })
        .setCookie('refresh_token', refreshToken, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 })
        .send({ ok: true, accessToken })
    })

    app.patch('/auth/password', { preHandler: authenticate }, async (request, reply) => {
      const body = changePasswordSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      await changePassword.run({ adminId: request.admin.adminId, ...body.data })
      // Invalidar sesión activa al cambiar contraseña
      await authRepository.setRefreshTokenHash(request.admin.adminId, null)
      reply.send({ ok: true })
    })

    app.post('/auth/login', { ...loginRateLimit }, async (request, reply) => {
      const body = loginSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      const admin = await loginUseCase.run(body.data)
      const { accessToken, refreshToken } = signTokens(admin.id, admin.email, undefined, admin.emailVerified)
      await authRepository.setRefreshTokenHash(admin.id, hashToken(refreshToken))

      reply
        .setCookie('access_token', accessToken, { ...COOKIE_OPTS, maxAge: 60 * 15 })
        .setCookie('refresh_token', refreshToken, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 })
        .send({ admin, accessToken })
    })

    app.post('/auth/switch-org', { preHandler: authenticate }, async (request, reply) => {
      const body = switchOrgSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      const isMember = await orgRepository.isMember(request.admin.adminId, body.data.organizationId)
      if (!isMember) return reply.code(403).send({ error: 'Forbidden' })

      const { accessToken, refreshToken } = signTokens(request.admin.adminId, request.admin.email, body.data.organizationId, request.admin.emailVerified)
      await authRepository.setRefreshTokenHash(request.admin.adminId, hashToken(refreshToken))

      reply
        .setCookie('access_token', accessToken, { ...COOKIE_OPTS, maxAge: 60 * 15 })
        .setCookie('refresh_token', refreshToken, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 })
        .send({ ok: true, accessToken })
    })

    app.post('/auth/refresh', async (request, reply) => {
      const token = request.cookies.refresh_token
      if (!token) return reply.code(401).send({ error: 'No refresh token' })

      try {
        const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET!) as { adminId: string; email: string; organizationId?: string; emailVerified?: boolean }

        const storedHash = await authRepository.getRefreshTokenHash(payload.adminId)
        if (!storedHash || storedHash !== hashToken(token)) {
          return reply.code(401).send({ error: 'Invalid refresh token' })
        }

        // Si el negocio se archivó, el token nuevo sale sin negocio y el panel elige otro.
        const organizationId = payload.organizationId && await orgRepository.isMember(payload.adminId, payload.organizationId)
          ? payload.organizationId
          : undefined
        const { accessToken, refreshToken: newRefreshToken } = signTokens(payload.adminId, payload.email, organizationId, payload.emailVerified ?? false)
        await authRepository.setRefreshTokenHash(payload.adminId, hashToken(newRefreshToken))

        reply
          .setCookie('access_token', accessToken, { ...COOKIE_OPTS, maxAge: 60 * 15 })
          .setCookie('refresh_token', newRefreshToken, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 })
          .send({ ok: true, accessToken })
      } catch {
        reply.code(401).send({ error: 'Invalid refresh token' })
      }
    })

    app.post('/auth/forgot-password', { ...forgotPasswordRateLimit }, async (request, reply) => {
      const body = forgotPasswordSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      await requestPasswordReset.run({ email: body.data.email })
      reply.send({ ok: true })
    })

    app.post('/auth/reset-password/:token', async (request, reply) => {
      const { token } = request.params as { token: string }
      const body = resetPasswordSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      const admin = await resetPassword.run({ token, newPassword: body.data.newPassword })
      // Invalidar cualquier sesión activa al resetear contraseña
      await authRepository.setRefreshTokenHash(admin.id, null)
      reply.send({ ok: true })
    })

    app.post('/auth/logout', { preHandler: authenticate }, async (request, reply) => {
      await authRepository.setRefreshTokenHash(request.admin.adminId, null)
      reply
        .clearCookie('access_token', { ...COOKIE_OPTS, maxAge: 0 })
        .clearCookie('refresh_token', { ...COOKIE_OPTS, maxAge: 0 })
        .send({ ok: true })
    })

    app.get('/auth/me', { preHandler: authenticate }, async (request, reply) => {
      reply.send({ admin: request.admin })
    })

    app.get('/auth/google', async (_request, reply) => {
      const params = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
        response_type: 'code',
        scope: 'openid email profile',
        access_type: 'offline',
      })
      reply.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`)
    })

    app.get('/auth/google/callback', async (request, reply) => {
      const { code: authCode } = request.query as { code?: string }
      if (!authCode) return reply.code(400).send({ error: 'Missing code' })

      const clientId = process.env.GOOGLE_CLIENT_ID
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET
      const redirectUri = process.env.GOOGLE_REDIRECT_URI
      if (!clientId || !clientSecret || !redirectUri) {
        return reply.code(503).send({ error: 'Google OAuth not configured' })
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: authCode,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      })

      const tokens = await tokenRes.json() as { id_token?: string; access_token?: string; error?: string }
      if (tokens.error || !tokens.id_token) {
        app.log.error({ googleError: tokens.error }, 'Google token exchange failed')
        return reply.code(401).send({ error: 'Google auth failed' })
      }

      // Verificar la firma, expiración y audience del ID token contra los servidores de Google.
      // jwt.decode() NO verifica la firma — cualquiera podría forjar un token.
      let payload: { sub: string; email: string; name: string }
      try {
        const oauthClient = new OAuth2Client(clientId)
        const ticket = await oauthClient.verifyIdToken({
          idToken: tokens.id_token,
          audience: clientId,
        })
        const p = ticket.getPayload()
        if (!p?.sub || !p?.email) throw new Error('Missing required fields in Google token')
        payload = { sub: p.sub, email: p.email, name: p.name ?? p.email }
      } catch (err) {
        app.log.error(err, 'Google ID token verification failed')
        return reply.code(401).send({ error: 'Invalid Google token' })
      }

      const admin = await googleAuthUseCase.run({
        googleId: payload.sub,
        email: payload.email,
        name: payload.name,
      })

      const code = await createSessionCode.run({ adminId: admin.id })
      const clientUrl = process.env.FRONTEND_URL ?? 'http://localhost:5173'
      reply.redirect(`${clientUrl}?code=${code}`)
    })

    app.post('/auth/session/exchange', async (request, reply) => {
      const { code } = request.body as { code?: string }
      if (!code) return reply.code(400).send({ error: 'Missing code' })

      const admin = await exchangeSessionCode.run({ code })
      const { accessToken, refreshToken } = signTokens(admin.id, admin.email, undefined, admin.emailVerified)
      await authRepository.setRefreshTokenHash(admin.id, hashToken(refreshToken))

      reply
        .setCookie('access_token', accessToken, { ...COOKIE_OPTS, maxAge: 60 * 15 })
        .setCookie('refresh_token', refreshToken, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 7 })
        .send({ admin, accessToken })
    })
  }
}
