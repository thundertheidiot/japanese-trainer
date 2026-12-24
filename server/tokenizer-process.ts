import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import kuromoji, { type Tokenizer } from 'kuromoji'
import type { RawToken } from './tokenizer.ts'

/** Splits the texts it is sent, answers and ends. Started by tokenizer.ts. */
const dicPath = join(dirname(fileURLToPath(import.meta.resolve('kuromoji'))), '../dict')
const tokenizer = await new Promise<Tokenizer>((resolve, reject) =>
  kuromoji.builder({ dicPath }).build((error, t) => (error ? reject(error) : resolve(t))),
)
/** IPADIC takes ？ and ！ for unknown nouns. */
const isMark = (s: string) => /^[\p{P}\p{S}\s]+$/u.test(s)
const known = (s: string | undefined) => (s && s !== '*' ? s : '')

const split = (text: string) =>
  tokenizer.tokenize(text).map(
    (t): RawToken => ({
      text: t.surface_form,
      base: known(t.basic_form) || t.surface_form,
      pos: isMark(t.surface_form) ? '記号' : t.pos,
      detail: isMark(t.surface_form) && t.pos !== '記号' ? '一般' : t.pos_detail_1,
      detail2: t.pos_detail_2,
      reading: known(t.reading),
    }),
  )

process.once('message', (texts: string[]) => process.send!(texts.map(split), () => process.disconnect()))
