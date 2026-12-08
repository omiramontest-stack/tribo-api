/**
 * Franja del pase: degradado diagonal del color de fondo al acento, sin adornos.
 * Con acento = fondo (franja sólida) queda un color liso.
 */
export function gradientStripSvg(primaryColor: string, accentColor: string, width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${primaryColor}"/>
        <stop offset="100%" stop-color="${accentColor}"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#grad)"/>
  </svg>`
}
