# Project guide

What this is, how to run and deploy it, how it's laid out and how to extend it.

Japanese study drills: hiragana / katakana recognition, plus vocabulary and sentence practice
(reading, meaning matching, speed typing) with JLPT levels, spaced-repetition scheduling and
text-to-speech. Svelte 5 + TypeScript + Vite.

It opens on **Today**: your Anki reviews, which you can do right here, a drill of the words you failed, a few AI-written sentences
using your recent words, and one grammar card. Everything you answer goes into one learner profile on
the server, shared by all your devices and readable by any AI you study with.

```sh
npm install
npm run dev      # http://localhost:5173
npm run server   # http://localhost:8787: profile, Anki proxy, AI; also serves dist/
npm run build    # static site in dist/
npm run check    # type check
npm test         # unit tests
```

## Server

`server/` is plain Node (24+) with no runtime dependencies. The drills work without it, but Sentences
and syncing don't. Configure it with environment variables, listed in `server/index.ts`. For the
Sentences tab, point it at any OpenAI-compatible API:

```sh
AI_BASE_URL=https://openrouter.ai/api/v1 AI_MODEL=... AI_API_KEY_FILE=~/key npm run server
```

### Login

With `OIDC_*` set, everything needs a login with your OpenID Connect server. Without it, whoever can reach
the port can use the trainer, so keep it on a trusted network. For Kanidm:

```sh
kanidm group create trainer_users
kanidm group add-members trainer_users you
kanidm system oauth2 create japanese-trainer "Japanese trainer" https://japanese.example.com
kanidm system oauth2 add-redirect-url japanese-trainer https://japanese.example.com/auth/callback
kanidm system oauth2 update-scope-map japanese-trainer trainer_users openid profile
kanidm system oauth2 show-basic-secret japanese-trainer    # goes in the client secret file
```

The issuer is `https://<your kanidm>/oauth2/openid/japanese-trainer`. A login lasts 14 days, also if the
account is removed from the group meanwhile. Everyone who may log in shares one learner profile.

### Reviews

`REVIEW_DECK` adds a Review button to Today for that deck (made for Kaishi 1.5k). It drives the review
screen of a real Anki through AnkiConnect, so scheduling, limits and undo are Anki's own. That Anki must be
one nobody else uses, such as a headless one. A timer that syncs it is fine. Add-ons or scripts that change
cards are not: undo takes back Anki's last change, whoever made it.

- It syncs before and after a session, and 5 minutes after the last answer if you just walk away.
- Sync your phone or PC before and after reviewing there. If the same card is answered in two places
  between syncs, only one of the two schedules survives.
- When it isn't certain what happened to an answer, for example because a sync changed the card on screen, the
  session stops and you start again from where Anki is.
- If Anki needs you to choose between two copies, reviews stop until you have. Nothing is overwritten.
- Leave Anki's timebox setting off: its message would block a headless Anki.

### For AI agents

`/mcp` is an MCP server (Streamable HTTP) with everything the trainer knows: `overview`, `items`, `answers`,
`sentences`, `rounds`, `anki_reviews`, `notes`, and `add_note` to leave something for later sessions. That is
the only thing agents can change. Set `API_TOKEN` and connect with:

```json
{ "type": "http", "url": "https://japanese.example.com/mcp", "headers": { "Authorization": "Bearer <token>" } }
```

Without MCP, the same token works for `GET /api/profile?days=30` (weakest items, sentence mistakes, notes) and
`POST /api/notes` `{"author": "...", "text": "..."}`.

### On a NixOS server

The flake's module runs the trainer. It reads your cards from an official Anki with AnkiConnect on the same
machine. That Anki can run without a display (`QT_QPA_PLATFORM=offscreen`), and syncs with AnkiWeb as usual.

In your flake:

```nix
inputs.japanese-trainer.url = "github:thundertheidiot/japanese-trainer";
```

In the server's configuration, with `inputs.japanese-trainer.nixosModules.default` among its modules:

```nix
services.japanese-trainer = {
  enable = true;
  publicUrl = "https://japanese.example.com";
  oidc = {
    issuer = "https://idm.example.com/oauth2/openid/japanese-trainer";
    clientSecretFile = "/run/secrets/trainer-oidc";
  };
  apiTokenFile = "/run/secrets/trainer-token";   # for AI agents, e.g. from `openssl rand -hex 32`
  reviewDeck = "Kaishi 1.5k";
  ai = {
    baseUrl = "https://openrouter.ai/api/v1";
    model = "...";
    apiKeyFile = "/run/secrets/openrouter";
  };
  # allowedNetworks = [ "10.0.0.0/24" ];         # if everything it talks to is in there
  # anki.port = 8765;                            # AnkiConnect's port
};

services.nginx = {
  enable = true;
  recommendedProxySettings = true;
  virtualHosts."japanese.example.com" = {
    forceSSL = true;    # plus your certificate
    locations."/".proxyPass = "http://127.0.0.1:8787";
  };
};
```

The secrets are files on the server, written as strings: a Nix path, or one put into a string, would copy
the secret to the world-readable store. They are read at start, so restart the service after changing one.

AnkiConnect answers any program on the same machine, with or without the trainer's login. Keep it on
127.0.0.1.

Without a desktop Anki, and without `reviewDeck`, `anki.enable = true` runs `anki/bridge.py` instead: a small read-only client built on
Anki's library. It needs `anki.username`, `anki.passwordFile` and `anki.syncUrl` for your own sync server
(NixOS has `services.anki-sync-server`). It isn't for AnkiWeb, whose
[terms](https://ankiweb.net/account/terms) don't allow third-party clients.

The services run as throwaway users without privileges, in a root file system holding only their own
packages, state and what name lookups and HTTPS need. They can listen on their own port only. By default they
may connect anywhere; `allowedNetworks` limits that. `nix flake check -L` runs two setups in VMs and fails if
the sandbox breaks something or gets looser. It doesn't include a real Kanidm or desktop Anki.

## Layout

```
server/                 HTTP server: app.ts (routes), auth.ts (login), review.ts (Anki reviews), store.ts (SQLite),
                        schedule.ts (drill intervals), ai.ts (prompts),
                        mcp.ts + learner.ts (MCP server and its queries), types.ts (shared),
                        grammar.ts (grammar syllabus, finder and questions, from the grammar-*.ts files)
anki/bridge.py          Headless Anki answering the AnkiConnect actions the trainer uses
nix/                    Packages, NixOS module, VM test
src/
  today/                Today page and how its drill and grammar card are picked
  review/               Reviewing a deck
  sentences/            Sentences tab: translate AI-written sentences
  data/                 Quiz data, no UI code
    kana/               Kana chart: types, row builders, hiragana, katakana (+ extended)
    vocab/
      vocab.json        Generated from JMdict by scripts/build-vocab.mjs (most common first)
      jlpt.json         JLPT level per vocab.json entry, generated by scripts/build-jlpt.mjs
      sentences.json    Tatoeba sentences with furigana, generated by scripts/build-sentences.mjs
      phrases.ts        Hand-picked everyday phrases with furigana markup
      types.ts          VocabEntry, VocabKind
  lib/
    japanese/           Kana tokenizing, reading → romaji matcher, furigana alignment (+ tests)
    quiz/               Mode-agnostic: QuizItem/QuizResult, answer checking, ResultTracker
    anki.ts             Read-only AnkiConnect client
    server.svelte.ts    Connection to server/: history sync, AI calls
    outbox.svelte.ts    Results waiting to be synced
    history.svelte.ts   Per-item study history + spaced-repetition schedule (all sources/modes)
    speech.svelte.ts    Browser text-to-speech for readings
    persisted.svelte.ts localStorage-backed $state
    settings.svelte.ts  User settings
  sources/              What to quiz on; each source has a setup screen that emits QuizItems
    registry.ts         SOURCES (shown as tabs)
    kana/               Kana chart rows
    vocab/              Words/phrases: filters (kana, JLPT, frequency, length), smart picking
    anki/               Words + example sentences from your Anki cards via AnkiConnect
  modes/                How to quiz; a mode can limit itself to some sources (`sources`)
    registry.ts         MODES
    single/             One item at a time
    grid/               Everything on screen at once
    match/              Match words to English meanings on a rolling board (vocab only)
    type/               Speed typing: a stream of words typed as romaji, with WPM and accuracy
  components/           Shared UI: row picker, mode picker, start bar, prompt (with furigana), results
  App.svelte            Tabs + setup → quiz → results flow
```

## Anki

The **Anki** tab reads your cards live through [AnkiConnect](https://foosoft.net/projects/anki-connect/)
(read-only). With the server running, it goes through the server, and nothing needs setting up in the
browser. Without it, Anki has to be open on the same machine, and AnkiConnect's `webCorsOriginList` must include the page's
origin (e.g. `http://localhost:5173`). Pick a deck and which cards (studied, recently reviewed, …);
the fields holding the word, reading/furigana, meaning and example sentence are guessed from their
names per note type and can be changed under **Fields**. Words with neither furigana nor a reading
field get their reading from the built-in dictionary.

## Extending

- **Add kana:** add a `row(...)` to a group in `data/kana/*.ts`. The first romaji is the one shown
  as the answer; the rest are accepted alternatives. Vocab picks new rows up automatically.
- **Add phrases:** append to `data/vocab/phrases.ts` (`npm test` checks each one is quizzable).
- **Add a mode:** create `modes/<name>/<Name>Mode.svelte` that takes `QuizModeProps`, records answers
  with `ResultTracker`, and calls `onfinish(tracker.result())`; register it in `modes/registry.ts`.
  Options declared there appear on the setup screen and reach the mode via `options`.
- **Add a source** (kanji meanings, numbers, …): make a setup component taking `SourceSetupProps` that
  calls `onstart(items)` with `QuizItem`s, and register it in `sources/registry.ts`.

## Grammar

`server/grammar.ts` teaches grammar one point at a time, for the server and the web app alike. Import only that file.

- `grammar-points.ts`: the syllabus in teaching order. Particles have one point per job (に has four). A point is
  introduced once its `needs` have been answered right, and not while three points are still shaky.
- `grammar-find.ts`: finds points in kuromoji tokens of plain text (no furigana markup). It would rather miss a use than name the wrong
  one. `grammar-words.ts` has the word lists it needs, such as which nouns are places (図書館で) or tools (バスで);
  add words there if uses go unnoticed.
- `grammar-questions.ts`: makes questions from a line and its English. Every wrong option has to be wrong for that
  English, so it skips a line when `grammar-english.ts` can't tell. `grammar-forms.ts` conjugates. A point left without
  a question gets a 'use' question ("what does this piece do?"), on a story line or else its syllabus example, so
  every point can be learned. `grammar-labels.ts` picks the wrong labels.

To add a point, put it in `GRAMMAR`, add a rule to `RULES`, a way to ask it to `BLANKS`, its id to a list in `SORTS`
(and to `ALIKE`, beside points it could be confused with), and sentences with and without it to `CASES` in `grammar.test.ts`, which runs the real tokenizer. Its progress is kept as `grammar:<id>`, so
don't rename ids.

## Regenerating the dictionary

```sh
# jmdict-eng-*.json from https://github.com/scriptin/jmdict-simplified/releases
# JMdict_e.gz from http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz (frequency tags)
# jpn_sentences.tsv from https://downloads.tatoeba.org/exports/per_language/jpn/ (bunzip2'd):
#   uncommon JMdict words are kept only if they appear in at least 3 Tatoeba sentences
node scripts/build-vocab.mjs jmdict-eng-X.json JMdict_e.gz jpn_sentences.tsv
```

## Regenerating JLPT levels

```sh
# n5.csv … n1.csv from https://github.com/jamsinclair/open-anki-jlpt-decks/tree/main/src
node scripts/build-jlpt.mjs path/to/csv-dir   # run after build-vocab.mjs
```

## Regenerating sentences

```sh
# jpn_sentences.tsv, jpn-eng_links.tsv (per_language/jpn) and eng_sentences.tsv (per_language/eng)
# from https://downloads.tatoeba.org/exports/, decompressed into one directory
node scripts/build-sentences.mjs path/to/tatoeba-dir   # run after build-vocab and build-jlpt
```

Readings come from the kuromoji tokenizer, so an occasional sentence has a wrong reading.

## Licence

The code is [AGPL-3.0-or-later](../LICENSE). The bundled dictionary and sentence data keep their own licences:

## Credits

Dictionary data from [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project),
© Electronic Dictionary Research and Development Group, used under
[CC BY-SA 4.0](https://www.edrdg.org/edrdg/licence.html). The generated `src/data/vocab/vocab.json`
is distributed under the same licence.

Example sentences from [Tatoeba](https://tatoeba.org), © Tatoeba contributors, used under
[CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/).

JLPT levels from [open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks) (MIT),
based on Jonathan Waller's [JLPT lists](http://www.tanos.co.uk/jlpt/) (CC BY). Only the levels are
used; meanings come from JMdict.
