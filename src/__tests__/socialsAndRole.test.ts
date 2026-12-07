import { describe, expect, it, mock } from 'bun:test'
import { normalizeSocialHandle, socialProfileUrl } from '../domain/wallet/socialProfiles.js'
import { themeBackFields } from '../infrastructure/apple/utils/passFieldUtils.js'
import { resolveWalletTheme } from '../domain/wallet/entities/WalletTheme.js'
import { GetMyOrganizationsUseCase } from '../application/organization/useCases/GetMyOrganizationsUseCase.js'
import type { OrganizationRepository } from '../domain/organization/repository/OrganizationRepository.js'

describe('socialProfiles', () => {
  it('normaliza el usuario', () => {
    expect(normalizeSocialHandle(' @cafeluna ')).toBe('cafeluna')
    expect(normalizeSocialHandle('')).toBeNull()
    expect(normalizeSocialHandle(null)).toBeNull()
    expect(normalizeSocialHandle('https://instagram.com/cafeluna')).toBe('https://instagram.com/cafeluna')
  })
  it('arma la URL de cada red y respeta URLs completas', () => {
    expect(socialProfileUrl('instagram', '@cafeluna')).toBe('https://instagram.com/cafeluna')
    expect(socialProfileUrl('facebook', 'cafeluna')).toBe('https://facebook.com/cafeluna')
    expect(socialProfileUrl('tiktok', 'cafeluna')).toBe('https://www.tiktok.com/@cafeluna')
    expect(socialProfileUrl('facebook', 'https://fb.me/x')).toBe('https://fb.me/x')
  })
})

describe('reverso del pase con redes', () => {
  it('Apple muestra enlaces de las redes configuradas', () => {
    const theme = resolveWalletTheme({ primaryColor: '#111111', accentColor: '#222222', logoUrl: null, theme: { back: { instagram: '@cafe', tiktok: 'cafe' } } } as never)
    const fields = themeBackFields(theme.back)
    expect(fields.map(f => f.key)).toEqual(['contact_instagram', 'contact_tiktok'])
    expect(fields[1].value).toBe('https://www.tiktok.com/@cafe')
  })
})

describe('GetMyOrganizationsUseCase', () => {
  it('incluye el rol del usuario en cada negocio', async () => {
    const org = { id: 'o1', name: 'Café' }
    const repo = { findMembershipsByAdminId: mock(async () => [{ organization: org, role: 'owner' }]) } as unknown as OrganizationRepository
    expect(await new GetMyOrganizationsUseCase(repo).run('a1')).toEqual([{ ...org, role: 'owner' } as never])
  })
})
