const HIRAGANA = /[ぁ-ゖ]/u
const KATAKANA = /[ァ-ヺー]/u

export const isHiragana = (c: string) => HIRAGANA.test(c)
export const isKatakana = (c: string) => KATAKANA.test(c)
export const isKana = (c: string) => isHiragana(c) || isKatakana(c)

/** Katakana → hiragana (leaves everything else, including ー, alone). */
export function toHiragana(text: string): string {
  return [...text]
    .map((c) => {
      const cp = c.codePointAt(0)!
      return cp >= 0x30a1 && cp <= 0x30f6 ? String.fromCodePoint(cp - 0x60) : c
    })
    .join('')
}
