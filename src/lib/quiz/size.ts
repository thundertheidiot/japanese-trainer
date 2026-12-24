/** Font size for a prompt in a one-at-a-time drill: long ones shrink to fit on one or two lines. */
export function promptSize(text: string): string {
  const n = [...text].length
  if (n <= 2) return 'clamp(96px, 30vw, 160px)'
  if (n <= 4) return 'clamp(56px, 16vw, 112px)'
  if (n <= 8) return 'clamp(40px, 10vw, 72px)'
  return 'clamp(28px, 6vw, 48px)'
}
