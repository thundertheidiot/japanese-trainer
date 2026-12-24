/** The part of kuromoji the server uses; the package has no types of its own. */
declare module 'kuromoji' {
  export interface IpadicToken {
    surface_form: string
    pos: string
    pos_detail_1: string
    pos_detail_2: string
    basic_form: string
    /** Missing for words that aren't in the dictionary. */
    reading?: string
  }
  export interface Tokenizer {
    tokenize(text: string): IpadicToken[]
  }
  const kuromoji: {
    builder(options: { dicPath: string }): { build(done: (error: Error | null, tokenizer: Tokenizer) => void): void }
  }
  export default kuromoji
}
