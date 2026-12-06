/**
 * Cursor opaco para paginar la actividad por keyset (createdAt DESC, id DESC). A
 * diferencia de OFFSET, no salta ni repite eventos cuando llegan eventos nuevos
 * mientras el usuario hace scroll.
 */
export interface ActivityCursor {
  createdAt: Date
  id: string
}

interface EncodedCursor {
  c: string
  i: string
}

export function encodeActivityCursor(cursor: ActivityCursor): string {
  const payload: EncodedCursor = { c: cursor.createdAt.toISOString(), i: cursor.id }
  return Buffer.from(JSON.stringify(payload)).toString('base64url')
}

/** Devuelve `null` si el cursor no es válido (se trata como "primera página"). */
export function decodeActivityCursor(raw: string | undefined | null): ActivityCursor | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<EncodedCursor>
    if (typeof parsed.c !== 'string' || typeof parsed.i !== 'string') return null
    const createdAt = new Date(parsed.c)
    if (Number.isNaN(createdAt.getTime())) return null
    return { createdAt, id: parsed.i }
  } catch {
    return null
  }
}
