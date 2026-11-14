# Kana Quiz

Hiragana / katakana recognition drill, plus vocabulary reading practice limited to the kana you
know. Svelte 5 + TypeScript + Vite.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/
npm run check    # type check
npm test         # unit tests (romaji matching, furigana, phrase data)
```

## Layout

```
src/
  data/                 Quiz data, no UI code
    kana/               Kana chart: types, row builders, hiragana, katakana (+ extended)
    vocab/
      vocab.json        Generated from JMdict by scripts/build-vocab.mjs (most common first)
      phrases.ts        Hand-picked everyday phrases with furigana markup
      types.ts          VocabEntry, VocabKind
  lib/
    japanese/           Kana tokenizing, reading → romaji matcher, furigana alignment (+ tests)
    quiz/               Mode-agnostic: QuizItem/QuizResult, answer checking, ResultTracker
    persisted.svelte.ts localStorage-backed $state
    settings.svelte.ts  User settings
  sources/              What to quiz on; each source has a setup screen that emits QuizItems
    registry.ts         SOURCES (shown as tabs)
    kana/               Kana chart rows
    vocab/              Words/phrases filtered by known kana (lazy-loads the dictionary)
  modes/                How to quiz; any mode works with any source
    registry.ts         MODES
    single/             One item at a time
    grid/               Everything on screen at once
  components/           Shared UI: row picker, mode picker, start bar, prompt (with furigana), results
  App.svelte            Tabs + setup → quiz → results flow
```

## Extending

- **Add kana:** add a `row(...)` to a group in `data/kana/*.ts`. The first romaji is the one shown
  as the answer; the rest are accepted alternatives. Vocab picks new rows up automatically.
- **Add phrases:** append to `data/vocab/phrases.ts` (`npm test` checks each one is quizzable).
- **Add a mode:** create `modes/<name>/<Name>Mode.svelte` that takes `QuizModeProps`, records answers
  with `ResultTracker`, and calls `onfinish(tracker.result())`; register it in `modes/registry.ts`.
  Options declared there appear on the setup screen and reach the mode via `options`.
- **Add a source** (kanji meanings, numbers, …): make a setup component taking `SourceSetupProps` that
  calls `onstart(items)` with `QuizItem`s, and register it in `sources/registry.ts`.

## Regenerating the dictionary

```sh
# jmdict-eng-common-*.json from https://github.com/scriptin/jmdict-simplified/releases
# JMdict_e.gz from http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz (frequency tags)
node scripts/build-vocab.mjs jmdict-eng-common-X.json JMdict_e.gz
```

## Credits

Dictionary data from [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project),
© Electronic Dictionary Research and Development Group, used under
[CC BY-SA 4.0](https://www.edrdg.org/edrdg/licence.html). The generated `src/data/vocab/vocab.json`
is distributed under the same licence.
