# Kana Quiz

Hiragana / katakana recognition drill. Svelte 5 + TypeScript + Vite.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/
npm run check    # type check
```

## Layout

```
src/
  data/kana/          Quiz data — no UI code
    types.ts          KanaEntry / KanaRow / KanaGroup / ScriptDef
    builders.ts       row('sa', 'し shi|si', …) helper, hiragana→katakana conversion
    hiragana.ts       The chart (main, dakuten, combination)
    katakana.ts       Derived from hiragana + katakana-only "Extended" group
    index.ts          SCRIPTS registry
  lib/
    quiz/             Mode-agnostic quiz logic
      selection.ts    Row selection keys → QuizItem pool
      answer.ts       Normalising / checking romaji
      tracker.svelte.ts  Shared per-run result recording
      types.ts        QuizItem, QuizResult
    persisted.svelte.ts  localStorage-backed $state
    settings.svelte.ts   User settings (selection, mode, options)
  modes/
    types.ts          QuizMode contract + props every mode receives
    registry.ts       MODES list
    single/           One kana at a time
    grid/             All kana on screen at once
  components/         Setup screen, row picker, results
  App.svelte          setup → quiz → results flow
```

## Extending

- **Add kana:** add a `row(...)` to a group in `data/kana/*.ts`. The first romaji is the one shown
  as the answer; the rest are accepted alternatives.
- **Add a script or group:** add a `KanaGroup` to the script's file, or a `ScriptDef` to `SCRIPTS`. Give
  a new script a `--<id>` colour in `app.css` and a `[data-script]` rule.
- **Add a mode:** create `modes/<name>/<Name>Mode.svelte` that takes `QuizModeProps`, records answers
  with `ResultTracker`, and calls `onfinish(tracker.result())`. Then register it in `modes/registry.ts`.
  Options declared there show up on the setup screen automatically and reach the mode via `options`.
