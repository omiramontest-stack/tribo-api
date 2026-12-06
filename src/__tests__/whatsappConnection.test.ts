/**
 * Tests — conexión de WhatsApp (QR).
 *
 * Bug en producción: WhatsApp respondía 405 "Connection Failure" antes del QR porque
 * fetchLatestBaileysVersion falla (404) y se anunciaba la versión empaquetada, ya
 * rechazada. Además cada reconexión reiniciaba el contador → bucle infinito de
 * "reconnecting" con attempt: 1.
 */
import { describe, it, expect, mock, beforeEach } from 'bun:test'
import { EventEmitter } from 'events'

const fetchLatestWaWebVersion = mock(async () => ({ version: [2, 3000, 2], isLatest: true }))
const fetchLatestBaileysVersion = mock(async () => ({ version: [2, 3000, 1], isLatest: false }))

const sockets: Array<{ ev: EventEmitter; end: ReturnType<typeof mock>; opts: { version: number[] } }> = []
const makeWASocket = mock((opts: { version: number[] }) => {
  const sock = { ev: new EventEmitter(), end: mock(async () => {}), logout: mock(async () => {}), user: null, opts }
  sockets.push(sock)
  return sock
})

mock.module('@whiskeysockets/baileys', () => ({
  default: makeWASocket,
  DisconnectReason: { loggedOut: 401, forbidden: 403, badSession: 500 },
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
}))
mock.module('../infrastructure/whatsapp/dbAuthState.js', () => ({
  useDbAuthState: async () => ({ state: {}, saveCreds: async () => {}, flushAll: async () => {} }),
}))

const { getWaVersion, invalidateWaVersion } = await import('../infrastructure/whatsapp/waVersion.js')
const { WhatsAppSessionManager } = await import('../infrastructure/whatsapp/WhatsAppSessionManager.js')

const realSetTimeout = globalThis.setTimeout
const tick = () => new Promise((r) => realSetTimeout(r, 5))

describe('getWaVersion', () => {
  beforeEach(() => {
    invalidateWaVersion()
    fetchLatestWaWebVersion.mockClear()
    fetchLatestBaileysVersion.mockClear()
  })

  it('prefers the live version from web.whatsapp.com and caches it', async () => {
    expect(await getWaVersion()).toEqual([2, 3000, 2])
    expect(await getWaVersion()).toEqual([2, 3000, 2])
    expect(fetchLatestWaWebVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatestBaileysVersion).not.toHaveBeenCalled()
  })

  it('falls back without caching the bundled version', async () => {
    fetchLatestWaWebVersion.mockImplementationOnce(async () => { throw new Error('down') })
    expect(await getWaVersion()).toEqual([2, 3000, 1])
    // La siguiente conexión vuelve a intentar web.whatsapp.com.
    expect(await getWaVersion()).toEqual([2, 3000, 2])
    expect(fetchLatestWaWebVersion).toHaveBeenCalledTimes(2)
  })
})

describe('WhatsAppSessionManager reconnects', () => {
  it('increments the attempt across reconnects and gives up with "failed"', async () => {
    sockets.length = 0
    const originalSetTimeout = globalThis.setTimeout
    // Ejecutar los reintentos al instante.
    globalThis.setTimeout = ((fn: () => void) => { fn(); return 0 }) as unknown as typeof setTimeout

    const manager = new WhatsAppSessionManager({} as never)
    const events: Array<[string, Record<string, unknown>]> = []
    manager.subscribe('org-1', (event, data) => events.push([event, data as Record<string, unknown>]))

    try {
      await manager.connect('org-1')
      for (let i = 0; i < 12 && sockets.length > 0; i++) {
        const sock = sockets[sockets.length - 1]
        sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 405 } } } })
        await tick()
        if (events.some(([e]) => e === 'failed')) break
      }
    } finally {
      globalThis.setTimeout = originalSetTimeout
    }

    const attempts = events.filter(([e]) => e === 'reconnecting').map(([, d]) => d.attempt)
    expect(attempts).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(events.at(-1)?.[0]).toBe('failed')
  })
})
