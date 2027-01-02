# Project guide

What this is, how to run and deploy it, how it's laid out and how to extend it.

Japanese study drills: hiragana / katakana recognition, plus vocabulary and sentence practice
(reading, recalling and matching meanings, speed typing) with JLPT levels, spaced-repetition scheduling and
text-to-speech. Svelte 5 + TypeScript + Vite.

It has three pages. **Garden** is the day's work: your card reviews, a drill of the meanings of words you failed,
listening, the story, a few AI-written sentences using your recent words, and the story's grammar that is due. **Start today** goes through reviews, trouble words, a duel, recordings, sentences and more in one go. **Practice** has everything you choose
yourself: kana, vocabulary (from your Anki cards or the dictionary), translating and building sentences, verb forms, listening and mix-ups. **Read** is the daily story. Everything you answer goes into your profile on
the server, shared by all your devices. Everyone who logs in has their own. The owner's is also readable by any AI she studies with.

```sh
npm install
npm run dev      # http://localhost:5173
cargo build --release --manifest-path cards/Cargo.toml   # the program that keeps the cards
npm run server   # http://localhost:8787: profiles, cards, AI; also serves dist/
npm run build    # static site in dist/
npm run check    # type check
npm test         # unit tests
```

`nix develop` gives you a shell with Node, npm, and what building `cards/` takes: Rust and protoc. `nix flake check -L` runs everything: all
tests with nothing skipped, the type check (`nix/checks.nix`), the Rust tests, the build, and the VMs (`nix/test.nix`). GitHub does that on every push (`.github/workflows/check.yml`).
The repository is on [Tangled](https://tangled.org/thunder.meowcloud.net/japanese-trainer), with a copy on GitHub. On every push to `main`, Tangled asks nixdots to update its `japanese-trainer` input (`.tangled/workflows/update-nixdots.yml`), which builds the package and opens a pull request there. It doesn't wait for GitHub's checks. It takes a `TANGLED_APP_PASSWORD` secret on Tangled.

`src/App.test.ts` opens the whole app in happy-dom and goes through the day's session as you would, by the names of buttons. Only what is outside the app is
fake: `src/testing/fake.ts` answers every request, and can hold a reply back until the test lets it go. It refuses what the server would: the wrong method, or an answer to a
review that is over. A test fails when the app asks for something the fake doesn't know, so a new route needs a line in its `replies`. On the server, a new route with somebody's data in it
needs a line in `server/separate.test.ts`, which checks that nobody gets to see or change what is somebody else's. A new step of the session needs one in `PLAY` in `src/testing/app.ts`, which says how to get it done.

## Server

`server/` is plain Node (24+). Its one npm dependency is the kuromoji tokenizer, which checks stories. It starts one
program of its own for the cards, see [Cards](#cards). The
drills work without the server, but Sentences, Story and syncing don't. Configure it with environment
variables, listed in `server/index.ts`. For the Sentences and Story tabs, point it at
albedo's proxy (`albedo proxy`, with the proxy extension on):

```sh
AI_BASE_URL=http://127.0.0.1:4318/v1 AI_MODEL=claude/claude-sonnet-5-6 AI_API_KEY_FILE=~/.albedo/proxy-key npm run server
```

`AI_MODEL` is the standard model. **AI** under Settings can pick another one for the story, for sentences and
answers, and for the tutor (`ai-models` in the settings table).

Each of them also has **Instructions** there, for what you'd otherwise tell the AI every time (`ai-instructions`, `server/custom.ts`). They go at the end of
the system prompt when a conversation starts: with the next episode, the next day's sentences or **Start fresh**, and the first question about an
episode. Conversations under way keep what they started with, as a change would make the provider's cache useless.

`server/ai.ts` uses the proxy's `/responses`, which keeps conversations: each request names the reply it goes on from and sends
only what is new, and the provider has the rest cached. Writing sentences and checking answers share one conversation a day
(`server/practice.ts`), so the AI knows what it wrote and what you got wrong. It starts over after 40 turns, on a new day, with another
model, or when the proxy no longer has it, and then gets your latest mistakes and notes again. An episode of the story is a
conversation of its own, which the rewrites go on with. 

Every request for sentences lists the grammar you've met or ticked (`metGrammar`), so they use that and not just the basics.

The Translate sentences page shows how big that conversation is, how much of the last request came from cache, and how long the cache
lasts: an hour after each request with a `claude/` model, as albedo asks for; other providers don't promise a time.
**Start fresh** drops the conversation, so an expired one isn't sent again in full.

The server saves translations in both directions. **Redo failed sentences** there brings
back saved answers graded Almost or Not quite, including older ones. Each exercise keeps its original
direction and grammar point; after you answer, you can compare with your previous answer. Getting it right
removes it from the redo queue without deleting the attempt history. Redo doesn't need to look up words
in Anki or generate new sentences, though it still uses the AI to check your translation.

**Almost** on a translation into Japanese comes with a hint that says where to look, such as "Check the particle after 駅", and you can correct your answer before
you see the right one. Only the first try is stored and counted, so the sentence still comes back in a redo round. The AI checks the second try too (`first` in
`CheckRequest`). A premade sentence you send to the AI yourself has no second try, as its answer is on the page by then.

**I was right** takes back what the AI said (`POST /api/sentences/right`): the stored answer becomes a correct one, and the AI doesn't hear of it as a mistake in later conversations.
An answer therefore only counts for its words and grammar once you go on to the next sentence, or leave, but as of when you gave it. After a second try the button is gone.

The AI also names the particles and verb forms that a translation into Japanese got wrong, out of those that **Build sentences** and **Verb forms** practice (`PARTICLE_POINTS`
and `FORM_POINTS` in `server/grammar-points.ts`). They are due again there right away, if you've met them before. Getting them right in a sentence changes nothing.

### Sentences without an AI

Members, and everybody when no AI is set up, get the sentences in `src/data/practice/sentences.json` (`src/sentences/premade.ts`). An answer listed there counts as right by
itself. For any other the page says that AI checking is unavailable, shows the translation, and you press **I was right** or **I was wrong** (`POST /api/sentences/answer`). Right counts
for all the words in the sentence, wrong only puts the sentence among the failed ones.

With an AI, **Sentences** on that page chooses between written and premade ones, for the Garden too. Premade ones are marked in the same way, with **Check with AI** next to the
buttons. **Always do AI checking** under Settings sends every answer to the AI instead. A grammar point can only be practiced with written ones.

To add a sentence:

- `ja` has its readings in brackets after every kanji run, `en` is the translation. `also` and `alsoJa` are other right answers; articles, contractions and punctuation don't matter.
- `words` are the Kaishi 1.5k words in it, in dictionary form, as `text|reading`. Sentences are picked by them, going by what is on your cards. Without cards they come in the order of the file, so easy ones go near the top. Meanings come from the
  app's dictionary; a word it doesn't have, or spells differently, needs one of its own: `text|reading|meaning`.
- `others` are the words that aren't in Kaishi, in the same form. Before you answer, the page says how many words of a sentence you haven't studied, and opens to show them.
- `npm run check:sentences` checks them all, or `npm run check:sentences -- new.json` a file of new ones: that every word is in Kaishi and in the sentence, has a meaning, and that
  no kanji is without furigana. It warns about words missing from `words` and `others`; with `--strict` those are errors. `--unused` lists the words no sentence has yet.

The word list is read from Kaishi in your Anki (with AnkiConnect) the first time and kept in `data/kaishi-words.json`; `--refresh` reads it again. Kaishi has no licence, so the list
isn't part of the repository.

### AI services

Another API works too if it has `/responses` with
`previous_response_id`.

Without a login, the server only answers to IP addresses, names without a dot (`localhost`, `homeserver`) and names ending in `.local`,
`.lan`, `.internal`, `.home.arpa` or `.localhost`, as a website could otherwise point its own domain at it. To open it at any other name, set `PUBLIC_URL`; several go in with spaces between them.

### Backups

Once a day the server copies every database to `DATA_DIR/backups` and keeps the last 14 copies of each: the owner's profile as `trainer-<date>.db`, her
cards in `cards/`, everyone else's in `learners/<account>/` in the same way, and who has which account in `accounts/`. Recordings and pictures
aren't in there; adding the deck again brings them back. If one database can't be read, the log says so and the others are still copied. The copies are on the same disk,
so have your own backup take that directory along. Copying `trainer.db` itself while the server runs can miss the latest answers. With the
NixOS module it's `/var/lib/private/japanese-trainer/backups`, which only root can read (`/var/lib/japanese-trainer` is a link to it).

To go back to one, stop the server, delete `trainer.db-wal` and `trainer.db-shm`, put the copy in place of `trainer.db` and start it again.

### Without a connection

After the first visit the browser keeps the app and its word data (about 5 MB), so it opens without a connection: kana and vocabulary drills work,
while everything with your cards, the AI or the server's voices doesn't. Answers wait on the device and are sent once the server can be reached again.
Browsers only allow this over https or on `localhost`.

`offline/` holds the service worker and the build step that lists the files for it. With a connection the page always comes from the server, so a new
version shows up at the next visit. `npm run dev` has no service worker.

### Story

One episode a day, written by the AI with the words on your cards (`server/story.ts`). It gets the cast,
a running summary of the whole story, summaries of the last five episodes and how the last one ended, so the
story goes on. It also gets the five newest learner notes, and up to eight studied words to work in that were
missed in the last two weeks, in drills or in Anki (`weakWords`). Two right answers in a row in drills take a
missed drill word off that list.

**Change where the story goes**, below the episode, tells the AI what you want from the story: a place, a plot,
less of something. It goes for the next episode, or for every one if you tick that.

**Write this episode again** replaces the latest episode, and **Write all episodes again** the whole story from
the start (`Stories.rewrite`, `POST /api/story/rewrite`). A new version follows your wish, teaches the same
grammar as the old one, and is told not to reuse its plot. The old episodes stay until every new one is written,
so a failure or a restart changes nothing. After that the old text, your replies and the tutor chats are gone.

The story has to make sense from its context (`SENSE`): ordinary life, one simple plot, every line following from
the ones before. The AI decides the plot first, and after writing it rereads the episode once and rewrites lines that
don't fit. `scene` is an English sentence above the text that says who is where and what they want.

The Japanese is checked, not taken on trust:

- **Words.** kuromoji splits each line (`server/tokenizer.ts`), and `server/story-words.ts` looks every word
  up among your cards: by dictionary form, in kana, and across tokens (お願いします is three). Particles,
  endings, helper verbs, numbers and the cast's names don't count. A counter does: 三回 is new until you have
  回. New words should be the next ones in your deck.
- **Grammar.** `chooseGrammar` picks at most one new point, plus the ones that are due or were missed, from
  your answers so far. `findGrammar` then has to find the new one in the text.
- Lines with more than one new word, and a missing new point, go back to the AI, at most twice. What is still
  wrong after that is kept and said on the page. A point that never made it in isn't counted as introduced.

In both reader views, tapping a word asks you to guess its meaning from context first. After a short pause,
**Show meaning** lets you check. A line's translation and breakdown work the same way, so you can still get
help when you're stuck.

A word whose meaning you've shown this way counts as looked up, once per episode (`src/lib/lookups.svelte.ts`). Names, particles and just opening the panel
don't. When you finish the episode, after its questions, the end page lists these words and they join the trouble words. A lookup isn't an answer: it has a table of its own
(`lookups`), syncs with the rest through `/api/sync`, and changes no schedule, accuracy or streak. The next answer about the word's meaning, right or
wrong, settles it, and from then on it's treated like any other word. Words that are on none of your cards are drilled from the built-in dictionary, unless
`DRILL_DICTIONARY` is off; those the dictionary lacks are only listed. With **Track progress** off nothing is noted.

**Listen first** plays an episode without its text, with buttons to repeat a line, go back one, or slow it down.

After reading come up to four questions about what happened, which the AI writes along with the episode (`plotQuestions`). One whose line had to be
rewritten is dropped, as it may no longer be true. They have no schedule. Episodes from before this have none.

At the end, someone from the story asks you something. Write back in Japanese, and the AI corrects it and answers as that person
(`replyTo`, `POST /api/story/reply`). It's kept with the episode. The question goes through the same check as the lines, and is left out when it's too hard.

Then there are questions on grammar, on the episode's own lines where possible. Reading alone isn't progress; answers
are, under ids like `grammar:te-iru`. **Grammar**, below the episode, lists everything the story teaches (`server/grammar-points.ts`). Tick what
you know already, one by one or a whole section, and save: the next episode brings in the first point that is left. A ticked point gets the
schedule of a known one without an answer being recorded, so it doesn't hold up new grammar, and it's checked 8 to 35 days later.
Taking a tick away starts the point over. "I know this already" on an episode's new point does the same as a tick.

Writing takes up to three AI calls of at most two minutes each, so `POST /api/story` only starts it and
`GET /api/story` says when it's done. The tokenizer needs about 400 MB for a second. It runs in a process of
its own, because memory freed by a worker thread stayed with the server.

### Tutor

With `ALBEDO_URL` and `ALBEDO_TOKEN` set, you can ask about the story while reading: select a part of it and press **Ask about this**,
or open **Ask the tutor** above the text. The chat is beside the text, and on a phone at the bottom. Its model is **Story tutor** under
Settings, and has to be named `profile/model`, as albedo's proxy names them.

Unlike the rest of the AI, this uses albedo's daemon and not its proxy (`server/albedo.ts`, `server/tutor.ts`). Each episode gets a session of its
own at the first question, with the episode in its system prompt, so you'll also find the chats in albedo. If you delete one there, the
next question starts a new one. The browser follows `GET /api/story/chat` (server-sent events). The trainer follows the
session over the daemon's WebSocket, and starts from a fresh snapshot after every lost connection.

- **The daemon's token is full access**: whoever has it can run commands as the user albedo runs as. It stays on the trainer's
  server, whose routes only ask about an episode, read that chat and stop an answer. They need a login; the API token doesn't open them. Without
  `OIDC_*`, the server refuses to start with this on, unless it's only used on this machine.
- **The tutor can run commands too.** albedo gives every session a Python tool, which can't be turned off. Every other extension is,
  except MCP with the servers `japanese-trainer` and `jisho`, by those names in albedo's settings, and `rolling`, which shortens long chats.
  The first request is about 3,600 tokens with a short episode.
- The daemon normally picks a new port and token at each start. Give it fixed ones in the environment of its service:
  `ALBEDO_PORT`, and `ALBEDO_TOKEN` with at least 32 characters.
- Sessions run in `/var/empty`, which is there on NixOS. `ALBEDO_WORKSPACE` names another directory; it has to exist where albedo runs.

### Login

With `OIDC_*` set, everything needs a login with your OpenID Connect server. Without it, whoever can reach
the port can use the trainer as its owner, so keep it on a trusted network. For Kanidm:

```sh
kanidm group create trainer_users
kanidm group add-members trainer_users you
kanidm system oauth2 create japanese-trainer "Japanese trainer" https://japanese.example.com
kanidm system oauth2 add-redirect-url japanese-trainer https://japanese.example.com/auth/callback
kanidm system oauth2 update-scope-map japanese-trainer trainer_users openid profile
kanidm system oauth2 show-basic-secret japanese-trainer    # goes in the client secret file
```

With several addresses in `PUBLIC_URL`, say one at home and one on the internet, add the redirect URL of each. A login ends at the address it
started at and only counts there, but it's the same account.

The issuer is `https://<your kanidm>/oauth2/openid/japanese-trainer`. A login lasts 14 days, also if the
account is removed from the group meanwhile. **Log out everywhere** in Settings ends all of your own.

To remove somebody, first take them out of the group in Kanidm (`kanidm group remove-members trainer_users them`), then press **Log out** next to their name
under Settings › Account. That ends all their logins, and requests still open are cut off. In the other order, or if they stay in the group, they can simply log
in again. Their data stays on the server. Only the owner can do this, logged in on the page itself: the API token doesn't open `/api/members`.

### Accounts

Whoever the login server lets in gets an account at their first visit (`server/accounts.ts`), so to invite somebody, add them to the group. There are two tiers:

- **owner**: one person, with everything. Has the profile from before there were accounts.
- **member**: everything but the AI: no story, sentences or tutor, and no choice of models. The server refuses those requests, the app only
  explains. VOICEVOX is for everyone.

`OWNER` says who the owner is, by username or subject as the login server sends them (`preferred_username`; Kanidm sends `name@domain` unless told to
prefer short names). It counts once: from her first login on, the account belongs to that subject, which never changes, and not to
the name. If it was wrong, the owner ends up in a new member account and the log says which name came; correct it and log in again.

Each account has files of its own, so one can't see into another by a forgotten filter in a query: `trainer.db` for the owner and `learners/<account>.db` for everyone
else, and `cards/<account>/`. `server/learners.ts` opens them. A route gets the `Learner` of whoever is asking, and has no other way to a profile.

A browser that two people use keeps their things apart, too: `src/lib/account.ts` puts one account's local storage aside when another one logs in.
When the storage is too full for that, everything stays as it was and the page only says so: it neither shows nor sends anything of the other account's.
`/mcp` and the API token are the owner's.

### Cards

**Cards** under Settings adds decks exported from Anki, picks the one to review, and sets how many new cards there are a day. Nothing talks to an Anki any more: `cards/` is a
small Rust program around Anki's own library, which does the importing, scheduling, searching and undoing. So the queue, the intervals on the buttons and
searches such as `rated:7` are Anki's. The server starts it once for everybody (`server/cards.ts`) and exchanges lines of JSON with it. It holds one ordinary Anki
collection per account and closes those nobody has used for half an hour. `CARDS_BIN` names the program, if it isn't where cargo puts it.

- **.apkg** adds a deck. Adding a newer version of one updates its notes and keeps your progress. Reviews that come with it count for XP, however old they are. New collections use FSRS.
- The deck to review is remembered by its id, so it may be renamed in Anki. If there is none yet or it's gone, it's the one with the most reviews lately, or else the biggest.
- **.colpkg** replaces the whole collection, with its history, settings and deck options. The one before stays as `before-import.anki2`, until the next time.
- To also review in the Anki app, use a sync server, see below. Otherwise there would be two histories that don't know about each other.
- When everything is reviewed, **More new cards today** goes on with as many as you say. That is Anki's own custom study: it's for today only, and the number of new cards a day stays the same.
- An answer sent twice counts once, and the device that starts reviewing last takes over. When it isn't certain that an answer was saved, the
  session ends, and starting again shows where the cards really are (`server/review.ts`).
- **A link** to an .apkg file adds a deck without sending it through your connection: the server downloads it (`server/download.ts`), and goes on when you leave the page
  or lose the connection. `POST /api/cards/download` only starts it, and `GET` says how far it is, or for ten minutes how it went. The link has to be the file's own, not a page
  with a download button. A .colpkg is refused, as it would replace everything. The download comes from inside your network, so as with sync servers, links from members have to lead to a
  public IPv4 address, after redirects too; the owner's can lead anywhere. With `allowedNetworks` set, only what is in there can be reached.
- Uploads can be large (Kaishi 1.5k is 109 MB), so a proxy has to let them through, but only at `/api/cards/import` and without storing them
  first: nginx would otherwise fill its disk with 2 GB from anybody, before the trainer can ask for a login. See [On a NixOS server](#on-a-nixos-server) for how; elsewhere up to 10 MB is enough.

To move here from Anki: sync it one last time, **File › Export**, *Anki Collection Package* with media, and add the file under **Cards**. Words keep their ids, so progress in
the trainer still belongs to the right ones. To go back, `cards/<account>/collection.anki2` opens in Anki.

### Syncing with the Anki app

With an [Anki sync server](https://docs.ankiweb.net/sync-server.html), the cards here and in Anki's own apps stay the same. Under **Cards**, everyone can enter the
address of theirs, with a username and password. NixOS has one:

```nix
services.anki-sync-server = {
  enable = true;
  users = [ { username = "you"; passwordFile = "/run/secrets/anki-sync"; } ];
};
services.nginx.virtualHosts."sync.example.com" = {
  forceSSL = true;    # plus your certificate
  locations."/".proxyPass = "http://127.0.0.1:27701";
};
services.japanese-trainer.ankiSyncUrl = "https://sync.example.com";   # suggests it, so people only need to log in
```

In AnkiDroid it goes under **Settings › Sync › Custom sync server**.

- It syncs when the Garden is opened (at most once a minute), before and after reviews, and 5 minutes after the last answer if you just walk away. Recordings follow in the
  background. As in Anki, sync the phone before and after reviewing there. Syncing makes answers final, so they can't be undone after it.
- When the two copies have nothing in common, somebody has to say which one to keep. That happens when both have cards the first time, after adding a .colpkg, and after changes to
  a note type. Nothing is replaced before that, unless one side has no cards at all. What was replaced here stays as `before-sync.anki2`, until the next time.
- Without the sync server, reviews go on with what is here, and it catches up later.
- While a file is being added under **Cards**, nothing syncs, so that recordings from both don't get mixed up. It catches up 5 minutes later, or with **Sync now**.
- An address without `https://` is only tried over plain http when it can't be outside a network: a private address, a name without a dot, or one like `.lan`.
- The password isn't stored, only the key that the sync server gives for it. That is in the account's database.
- Not AnkiWeb, whose [terms](https://ankiweb.net/account/terms) allow only Anki's own apps.
- The trainer connects from inside your network. So members can only name servers with a public IPv4 address, or the one in `ankiSyncUrl` (`ANKI_SYNC_URL`). IPv6 doesn't
  count, as devices at home often have public addresses there. The owner can name any. With `allowedNetworks` set, that has to cover it too.
- After connecting to another sync server, or as another user, all recordings are compared again. `collection.media-of` says whose the last ones were.

The code is in `cards/src/sync.rs`, with Anki's own client, and `server/sync.ts`. `server/sync.test.ts` tries it against the real server when `ANKI_SYNC_SERVER` names that program,
as `nix flake check` does.

The Anki version is in `cards/Cargo.toml` and `nix/cards.nix`; change both, and the hash. The packages in `cards/fixtures/` were made by Anki itself with `make.py`, and
`server/cards.test.ts` runs the real program on them. It's skipped when the program isn't built, except where `CARDS_BIN` is set, as in `nix flake check`.

### For AI agents

`/mcp` is an MCP server (Streamable HTTP) with everything the trainer knows: `overview`, `items`, `answers`,
`sentences`, `rounds`, `anki_reviews`, `notes`, and `add_note` to leave something for later sessions. That is
the only thing agents can change. Set `API_TOKEN` and connect with:

```json
{ "type": "http", "url": "https://japanese.example.com/mcp", "headers": { "Authorization": "Bearer <token>" } }
```

Without MCP, the same token works for `GET /api/profile?days=30` (weakest items, sentence mistakes, notes) and
`POST /api/notes` `{"author": "...", "text": "..."}`.

### Mix-ups

The Mix-ups page draws what you take for what. It goes through the last 180 days of wrong answers: a picked
meaning or typed English that belongs to another studied word, or romaji that is how another word or kana is
read. An answer that fits two words counts half for each, and one that fits more or none is left out. Dashed lines are
guesses: studied words that share a spelling or a meaning or are one kana apart, when Anki has one of them as failed in
the last 30 days.

**Add a pair** puts two words or two kana of your choice on the map, such as 持つ and 待つ. You can look them up in Japanese, in romaji or by meaning,
among your cards and in the built-in dictionary. Your pairs stay until you remove them, however well you know them, and don't take room from the
others. The server keeps them (`mixup-pairs` in the settings table), so they're on all your devices; without a connection they wait in the browser.
Two that mean or sound the same can't be paired, and two with one spelling need an example sentence each, so they have to be on cards.

Clicking a line plays a duel of 8 questions. Furigana stays hidden until you've answered, unless you switch it on. Every mix-up adds 1 to a pair and every right duel answer takes 0.25
off, so a clean duel clears two. With an AI set up, new sentences are written for the two words as the duel starts (`POST /api/ai/duel`, in the same conversation
as the Sentences page): a card's own sentence is soon known by its look, so it's only asked about once per duel. Questions already on screen keep what they
show, and without an AI, or while it hasn't answered, the card's sentence is used. Duel answers are stored with mode `duel` and the other word in `against`, and count
for the word's meaning (kana: reading) like any other drill. Without a server, the map knows only this browser's answers.

### Building sentences

**Build sentences** shows an English sentence and the Japanese words for it in a jumble. You drag or tap them into place and give each word its particle. The code is in
`src/builder/`; it needs neither the AI nor, once the app has been opened, a connection.

The sentences aren't from a list. `frames.ts` has verbs with the words each one takes and the job of each word (`jobs.ts`), and `make.ts` fills them in at random. So the app knows
every right answer and the reason for it, and what you can learn from it is the rule: the same noun comes with another particle as soon as the verb changes.

- **Words** come from your cards where possible. One you don't study has its meaning written on it. Without Anki, all of them do.
- **All eleven particles** are always there and can be used as often as you like, so nothing can be worked out from what is left.
- **More than one answer can be right** (`check.ts`): phrases go in any order as long as the verb is last, へ is as good as に for where you go, が is taken for は. What is possible but
  means something else, such as まで for に, is pointed out and not counted.
- **Only the first try counts**, for each use of a particle by itself, under ids like `grammar:ni-goal#production`. They are the points of the story's syllabus, but with a schedule of
  their own: building doesn't change which grammar the story brings in.
- **A mistake** brings the same rule back with another verb, and then the particle you put instead, with the same noun, where that one is right (`plan.ts`).
- **Step by step** starts with は, を, に and で, and adds up to two uses a round while the ones you have go well. The other choices put uses side by side that are easily mixed up.

To add a verb, put it in `FRAMES` with its slots, and nouns for them in `words.ts`. Every wrong particle has to be wrong for the English shown, so leave out a slot that allows a second
reading, or list what is possible under `maybe`. `builder.test.ts` compares the uses with what the story's grammar finder says about the same sentences.

### Verb forms

**Verb forms** under Practice gives you a verb and a form to put it in: 〜て, 〜ない, 〜ば, the passive and so on. Like Build, it needs neither the AI nor a
connection. The code is in `src/forms/`; `server/grammar-forms.ts` does the conjugating.

- **Verbs** are picked from about 80 common ones, those on your cards first. Every kind (食べる, 飲む, 書く…) takes its turn, whatever is on the cards.
- **Forms** come in two at a time, but the ones you know from the story's grammar list are there from the start.
- **A mistake** is explained with the sounds of that verb, and brings the same change back with another verb of its kind. If it follows a pattern, the page says which
  (`slips.ts`): the ます stem before 〜ない, 食べる changed like 作る or the other way round, 〜ている, another form, the て of other verbs.
- **The right form with the wrong kanji**, such as 課さない for 貸さない, isn't counted: you type it again.
- Answers are kept under ids like `grammar:te#production`, apart from what the story asks.

To add a verb, put it in `LIST` in `verbs.ts`. One that looks like 食べる but changes like 作る also has to be in `LIKE_TSUKURU`.

### Word meanings

**Word meanings** under Practice shows a sentence with a word that has several meanings, such as もう or かける, and you pick the one it has there. Afterwards it shows the
translation and how the sentence tells. It needs neither the AI nor a connection. The code is in `src/senses/`, the sentences are in `src/data/practice/senses.json`.

- **The choices are uses, not English words**: もう is "already, yet", "not any more" and "one more (another, again)", because Japanese doesn't tell already from yet there.
- **Words** are those on your cards, plus から and と. You can also take all of them or a single one. Without any of them on your cards, it's all.
- **A round** has a word about four times, so its meanings come next to each other. Missed and due words come first, then new ones in the order of the file. Sentences you've had least come first.
- **A mistake** brings the same meaning back in another sentence.
- Each meaning has its own schedule, under ids like `sense:もう|もう:more#meaning`, apart from the word's own. The Garden leaves them out.

To add a word, give it at least two meanings with three sentences each. The word is in `<b>`, in the form it has there, and every kanji has its reading in brackets. `why` has to be true of all
sentences of that meaning. No sentence may fit two of the meanings: have somebody answer them without seeing which one is meant. The ids (`id`) stay, as answers are stored under them.

### On a NixOS server

The flake's module runs the trainer, with everything it needs for the cards.

In your flake:

```nix
inputs.japanese-trainer.url = "git+https://tangled.org/thunder.meowcloud.net/japanese-trainer";
```

In the server's configuration, with `inputs.japanese-trainer.nixosModules.default` among its modules:

```nix
services.japanese-trainer = {
  enable = true;
  publicUrl = "https://japanese.example.com";    # or a list of several
  oidc = {
    issuer = "https://idm.example.com/oauth2/openid/japanese-trainer";
    clientSecretFile = "/run/secrets/trainer-oidc";
    owner = "you@idm.example.com";               # your username there, see Accounts
  };
  apiTokenFile = "/run/secrets/trainer-token";   # for AI agents, e.g. from `openssl rand -hex 32`
  ai = {
    baseUrl = "https://openrouter.ai/api/v1";
    model = "...";
    apiKeyFile = "/run/secrets/openrouter";
  };
  # albedo = {                                   # ask a tutor about the story, see Tutor
  #   url = "http://127.0.0.1:4320";
  #   tokenFile = "/run/secrets/albedo-token";
  # };
  # voicevox.enable = true;                      # read aloud with VOICEVOX, see below
  # allowedNetworks = [ "10.0.0.0/24" ];         # if everything it talks to is in there
};

services.nginx = {
  enable = true;
  recommendedProxySettings = true;
  virtualHosts."japanese.example.com" = {
    forceSSL = true;    # plus your certificate
    locations."/".proxyPass = "http://127.0.0.1:8787";
    locations."= /api/cards/import" = {          # decks from Anki come with their recordings
      proxyPass = "http://127.0.0.1:8787";
      extraConfig = ''
        client_max_body_size 2g;
        proxy_request_buffering off;             # or anybody could fill the disk without a login
      '';
    };
  };
};
```

The secrets are files on the server, written as strings: a Nix path, or one put into a string, would copy
the secret to the world-readable store. They are read at start, so restart the service after changing one.

`voicevox.enable = true` runs a VOICEVOX engine, reachable from this machine only (by any program on it). Its runtime is free of charge but not free software, so
it has to be allowed:

```nix
nixpkgs.config.allowUnfreePredicate = pkg: builtins.elem (lib.getName pkg) [ "voicevox-onnxruntime" ];
```

The services run as throwaway users without privileges, in a root file system holding only their own
packages, state and what name lookups and HTTPS need. They can listen on their own port only. By default they
may connect anywhere; `allowedNetworks` limits that. `nix flake check -L` runs two setups in VMs and fails if
the sandbox breaks something or gets looser. It doesn't include a real Kanidm.

Everything the trainer keeps is in `/var/lib/private/japanese-trainer`. If the server forgets its root file system on
reboot, that is the directory to mount from somewhere lasting; the trainer waits for the mount. Who owns the files
there doesn't matter, as systemd hands them to the throwaway user at start.

## Layout

```
server/                 HTTP server: app.ts (routes), auth.ts (login), accounts.ts (who there is), learners.ts (what belongs to each),
                        cards.ts (talks to cards/), sync.ts (with a sync server for Anki), review.ts (review sessions), store.ts (one learner's SQLite),
                        schedule.ts (drill intervals), ai.ts (AI requests),
                        practice.ts (writing and checking sentences), custom.ts (your own instructions), backup.ts (daily copies),
                        story.ts + story-words.ts + tokenizer.ts (daily story and its check),
                        albedo.ts (client for albedo's daemon), tutor.ts (chats about episodes),
                        jisho.ts (dictionary search), mcp.ts + learner.ts (MCP server and its queries), mixups.ts (answers and your own pairs for the Mix-ups page), pairs.ts (changes to those, shared),
                        today.ts (what was finished today), audio.ts (recordings for Listen), voice.ts + voice-queue.ts + voice-cast.ts (VOICEVOX), progress.ts (XP, garden),
                        types.ts (shared),
                        grammar.ts (grammar syllabus, finder and questions, from the grammar-*.ts files)
offline/                Service worker that keeps the app on the device, and the Vite plugin that builds it
cards/                  Rust program that keeps everyone's Anki collections, with Anki's own library
nix/                    Packages, NixOS module, VM test
src/
  today/                Garden page (`today` in the code), how its drills are picked, and the day's session (session.ts)
  word/                 The page of one word: about.ts finds what is on it
  garden/               The look: plants, fields of words, and the scene around one word at a time
  review/               Reviewing a deck
  cards/                Adding decks and choosing the one to review
  sentences/            Translate sentences: translate AI-written sentences
  story/                Read: reading, word and grammar explanations, the tutor, questions, grammar so far
  jisho/                The dictionary pane
  progress/             XP pop-ups, the page with all words and badges
  voice/                Voice picker, and clips from the server
  listen/               Listening: play a premade sentence or a card's recording, type what it was
  builder/              Build sentences: frames.ts (verbs and what they take), words.ts, jobs.ts (what particles do), make.ts (sentences),
                        check.ts (what is right), plan.ts (what comes next), Board.svelte (dragging)
  forms/                Verb forms: verbs.ts (verbs and their readings), forms.ts (what is asked, and why it's so), slips.ts (what went wrong)
  senses/               Word meanings: senses.ts (which words, and what is asked)
  mixups/               Mix-ups: words.ts (what can be mixed up), pairs.ts (answers -> pairs, guesses, strength),
                        duel.ts (questions with one right answer), layout.ts (where the map puts words),
                        own.svelte.ts (pairs you added), search.ts (looking up words for them)
  data/                 Quiz data, no UI code
    kana/               Kana chart: types, row builders, hiragana, katakana (+ extended)
    vocab/
      vocab.json        Generated from JMdict by scripts/build-vocab.mjs (the words most used in Tatoeba's sentences first)
      jlpt.json         JLPT level per vocab.json entry, generated by scripts/build-jlpt.mjs
      sentences.json    Tatoeba sentences with furigana, generated by scripts/build-sentences.mjs
      phrases.ts        Hand-picked everyday phrases with furigana markup
      types.ts          VocabEntry, VocabKind
  lib/
    japanese/           Kana tokenizing, reading → romaji matcher, furigana alignment (+ tests)
    quiz/               Mode-agnostic: QuizItem/QuizResult, answer checking, naming mistakes (slip.ts), ResultTracker
    anki.ts             Looks cards up, on the server or in an Anki on this machine
    account.ts          Keeps two people on one browser apart
    server.svelte.ts    Connection to server/: history sync, AI calls
    outbox.svelte.ts    Results waiting to be synced
    back.svelte.ts    The browser's Back and Forward buttons, see below
    history.svelte.ts   Per-item study history + spaced-repetition schedule (all sources/modes)
    speech.svelte.ts    Reading aloud: VOICEVOX, else the browser
    persisted.svelte.ts localStorage-backed $state
    settings.svelte.ts  User settings
  practice/             The Practice page: PracticeFrame.svelte (the list, and the chosen page next to it), and what setup pages are made of:
                        Choice.svelte, Fold.svelte, ExerciseOptions.svelte. grammar.ts has the schedules of particles and verb forms
  sources/              What to quiz on; each source has a setup screen that emits QuizItems
    registry.ts         SOURCES
    WordsSetup.svelte   Vocabulary: the exercise and where the words come from, above the setup of vocab/ or anki/
    Round.svelte        The words up next, to choose or filter, for vocabulary and Anki
    kana/               Kana chart rows
    vocab/              Words/phrases: filters (kana, JLPT, frequency, length, known kanji), smart picking
    anki/               Words + example sentences from your cards
  modes/                How to quiz; a mode can limit itself to some sources (`sources`)
    registry.ts         MODES
    single/             Type the reading, one item at a time
    meaning/            Type the English, one item at a time (vocab and anki)
    produce/            See the English, type the Japanese (vocab and anki)
    grid/               Everything on screen at once (kana only)
    match/              Match words to English meanings on a rolling board (vocab and anki)
    type/               Speed typing: a stream of words typed as romaji, with WPM and accuracy
  components/           Shared UI: settings menu, kana rows, start bar, prompt (with furigana), results
  testing/              For tests of the whole app: what is outside of it (fake.ts), and using the page (app.ts)
  App.svelte            Pages + setup → quiz → results flow
  app.css               Colours and the shared buttons, chips and selects
```

### The Back button

Whatever can be left again is a layer in `src/lib/back.svelte.ts`, with one entry in the browser's history: Back closes the top layer. When something is closed on the
page itself, its entry goes too. In a component, `backLayer(() => open, close)` does it all; `close` should be what the button on the page does. Tabs are layers
as well (`goTo` in `App.svelte`), and so are rounds, reviews, a session as a whole, the settings, word pages, episodes and the dictionary. If `close` has to wait for something to be saved, the
entry comes back until the layer is gone. Don't call `history.pushState` anywhere else.

## What counts as knowing a word

Reading a word, knowing what it means, recognising it by ear and coming up with it from the English are separate skills, and each has its own
schedule, misses and "due" date. In the history, reading is stored under the item's plain id (`anki:1`), the others
with a suffix (`anki:1#meaning`, `anki:1#listening`, `anki:1#production`; `skillId` in `server/schedule.ts`).

| Skill | Practiced by |
| --- | --- |
| reading | Type how it is read, All at once (kana), Speed typing |
| meaning | Type what it means, Match meanings, Sentences into English; for each meaning of a word by itself, Word meanings |
| listening | Listening |
| production | Type the Japanese, Sentences into Japanese; for grammar, Build and Verb forms |

- **Progress from before this split stays where it was**, on the plain id. So it now counts as reading, including
  what came from matching meanings and from sentences, and every word starts as new for its meaning.
- The setup screens show, and smart order uses, the schedule of the skill the chosen mode tests.
  "Reset progress" forgets all skills of the matching words.
- Reading drills don't show the English until you've answered.
- Two words written the same way (聞く "to ask", 聞く "to hear") are told apart by the card's example sentence.
  Without one, a meaning drill shows the reading and a reading drill the English.
- **Type what it means** accepts any one of the meanings listed, with a small typo (`src/lib/quiz/meaning.ts`). A fair answer it
  refuses can be taken back with "I was right"; nothing of the miss is kept. It leaves example sentences out.
- **Type the Japanese** takes rōmaji, kana or kanji. When your answer is another word for the same English, going by the built-in dictionary, it isn't
  counted: you're asked again, with the card's sentence as a hint.
- **Speed typing** scores a word when the run ends, so one fixed with Backspace counts as right. A word ended by
  accident is a slip: it costs speed, but isn't stored and doesn't touch the schedule. The rule is in
  `src/modes/type/slips.ts`.
- **Trouble words** on the Garden page asks for the meaning of words you failed in Anki, plus meanings you looked up in the story or missed here. Up to five words
  that keep failing come first, every day: cards failed on three days or five times in the last 30 days, until you've had three days with them without a
  miss (`stuckCards` in `server/learner.ts`; it needs the server, which has Anki's log). Up to five looked-up words always get a place (`MIN_LOOKED` in `src/today/today.ts`). What you misread here, and words to recall
  from English, get drills of their own below that.

### Mistakes

A wrong answer is given a name when it has one. **Right except for** the long vowel, the small っ, ん or the ゛ comes from `src/lib/quiz/slip.ts`, which compares
the two spellings with that one thing taken out of both. If the answer belongs to another word you study, it says which. After a slip in a long vowel or っ,
the results offer a drill of ten words with those sounds, starting with the ones where they went wrong.

### The page of a word

Tap a plant under **Words and badges** to see how well you know the word in each skill, what you mixed it up with (with a duel to tell the two apart), what you
answered instead, your other words with the same kanji, and sentences: the card's own, and up to three from Tatoeba with the fewest kanji you haven't had.
**Listen** plays the card's recording if there is one.

### Jisho

**Jisho** at the top opens a search of [jisho.org](https://jisho.org) next to the page, or over its bottom half on smaller screens. It takes Japanese in any form, romaji, English,
and tags such as `#jlpt-n5`. Ctrl+K opens it, with what is selected, and closes it again, in a drill or a review too. With something new selected while it is open,
Ctrl+K looks that up instead. A tapped word in the story, the page of a word and a card
whose answer is shown have a **Jisho** button that looks up the word, in the story by its plain form.

The browser asks `GET /api/jisho?keyword=…&page=…`, and `server/jisho.ts` asks Jisho's API, which refuses requests without a user agent of their own. The last 500 searches
are kept in memory. It needs the trainer's server and the internet: with `allowedNetworks` set, Jisho's addresses would have to be in there.

### Today's session

**Start today** in the Garden leads through up to 15 reviews, 10 trouble words, a duel, 5 readings, 5 words from English, 5 verb forms, 3 sentences to build, 3 recordings and 2 sentences, one of them into Japanese: about a quarter of an hour. The numbers are in
`src/today/session.ts`. It leaves out what isn't there or was done today, and any step can be skipped. After the reviews the drills are picked again, with what you just failed, and after the trouble words so is the duel. If you stop, **Continue today** goes on with the steps that are left.
Reviews beyond the 15 stay due in Anki.

- **The duel** is between the two words you mixed up most in the last 30 days and haven't made up for, or else a pair you added and never played.
- **Verb forms and sentences to build** are about up to three forms and two particles: the shakiest ones that are due, and new ones if there are fewer (`src/practice/grammar.ts`). Each is asked
  once, then mistakes come back. They are left out while none is due, so they begin after your first round under Practice, or after a translation that got one wrong. The Garden lists which
  ones they are, and starts a longer round with them.
- **Words from English** are the ones due, then up to five new ones: words whose meaning you got right here, or that Anki waits a week or more with.
- What you finished is kept on the server for the day (`today-done` in the settings table), so another device goes on where you stopped.

## Anki

**My Anki cards** under Practice > Vocabulary practices the words on your cards, which the server keeps (see [Cards](#cards)). Without a server, it reads them from an Anki that is open on
the same machine, through [AnkiConnect](https://foosoft.net/projects/anki-connect/) (read-only), whose `webCorsOriginList` must include the page's
origin (e.g. `http://localhost:5173`). Pick a deck and which cards (studied, recently reviewed, …) under Filters;
the fields holding the word, reading/furigana, meaning and example sentence are guessed from their
names per note type and can be changed under **Card fields** there. Words with neither furigana nor a reading
field get their reading from the built-in dictionary.

### Kanji I know

**Dictionary, only kanji I know** under Practice > Vocabulary draws random words and sentences from the built-in data that use only kana and
the kanji on your studied Anki cards, without furigana (`src/sources/vocab/known.ts`). Any card that isn't new counts as studied,
and only its word does, not its example sentence. Words that are on a card themselves are left out unless you switch that off.
It has filters of its own, and so do the dictionary and your Anki cards. The exercise stays the same when you switch.

### XP, streaks and the garden

`server/progress.ts` works everything out from the stored answers, Anki's review log (copied into `anki_log`, so reviews done
elsewhere count) and finished rounds. No totals are stored, so devices can't disagree and old answers count too. The server remembers in memory
how far it has counted and only adds what's new; when something arrives late, it counts from the start again.

- An item pays once a study day, and extra when it moves up its schedule, which needs a longer wait each time. Resetting progress
  doesn't let you earn it again. The numbers are at the top of the file and explained on the page itself.
- A day counts for the streak from 20 XP. Every seventh day in a row earns a charm (お守り, two at most), used up on a missed day.
- Three quests a day, picked by date. Finished quests and badges are written down in `awards`, so changing the lists later takes
  nothing away.
- A plant in the garden is a word with all its skills; it blooms when nearly three of them are known, and is thirsty when one is due.

### Plants

Every word is drawn as a plant: seed, sprout, leaves, bud, flower (`stageOf` in `server/schedule.ts`), drooping when it's due. On a review card
the plant shows how long Anki would wait after Good instead (`stageOfInterval` in `src/garden/plants.ts`). Colour and shape come from the word itself, so
a word keeps its plant.

Under Practice, the field shows the words of the next round. **Choose words** lets you tap some to practice only those, and a number such as "12 due" draws from those.
The Kana page can pick the rows that are due, shaky (missed before and not known yet) or not started.

### Japanese font

**Japanese font** under Settings changes every Japanese character: Standard (Noto Sans JP), Textbook (Klee One, close to handwriting),
Book print (Noto Serif JP) or Rounded (Zen Maru Gothic). They come from Google Fonts and are fetched when used. English is always
Zen Maru Gothic, from `src/assets/fonts` and without its Japanese, so it can't get mixed in. To add a font, put it in `index.html`, `app.css`,
`FontChoice` and `settings/General.svelte`.

### Vertical text

**Vertical text** under Settings sets stories, review cards and practice sentences in columns from right to left. Stories have the switch above the text
too, and reviews have Settings at the top right. Reading line by line stays horizontal. On a wide window, a vertical review card has its answer to
the left of the text instead of below.

### Voices

With a [VOICEVOX](https://voicevox.hiroshiba.jp) engine behind it (`VOICE_URL`), the trainer reads aloud with its voices instead of
the browser's. **Voices** under Settings picks who reads drills, the story's narrator and everybody in it, and sets speed, pitch,
intonation and pauses. The choice is stored on the server, for all devices. If the engine can't be reached, the browser speaks.

- The engine says one thing at a time; it can't do more, so `server/voice-queue.ts` decides what comes next. What somebody waits for goes first, then what
  the app thinks they need next, then what is made ahead. Within each, people take turns.
- Made ahead, whenever nobody asked for anything for two seconds: the lines of an episode, once it's written and when it's opened, and the words of the
  day's drills when the Garden is opened. Changing a voice or its speed means making them again.
- The log says when somebody waited more than 3 seconds for their turn. If that happens a lot, the machine is too slow for everybody using it:
  raise `voicevox.threads`.
- A line is made once for everybody and kept in `DATA_DIR/voice` (up to 300 MB, those not heard for longest go first).
- Making a line takes a moment, so drills ask for the current word and the next two ahead (`prepareItems` in `lib/speech.svelte.ts`). If a word
  still comes late and you're already typing the next answer, it's skipped.
- The engine guesses readings and gets some wrong (方, 一日, 何). `server/voice.ts` compares its reading with the furigana and gives it
  only the words it got wrong in kana, so the rest keeps its melody.
- No.7 runs a word's first vowel together with the same one before it (どれがあなた sounds like どれがなた). `partVowels` in `server/voice.ts` gives both
  their length back. Whoever changes how things are said has to raise the number in `understand`'s key, or the clips already made stay.
- **Random voice** has one of several chosen voices read each word or sentence outside the story. `randomVoice` in `server/voice-cast.ts` goes by the
  text and the date: what was fetched ahead fits, a repeat is the same voice, and the next day it may be another.
- People who join the story get a voice by their name (`server/voice-cast.ts`), so it stays the same.
- Listening has the premade sentences read by the main voice, or plays the recordings on your cards. A round's sentences are made ahead once it starts.
- The voices ask for a credit such as `VOICEVOX:No.7`, which the app shows at the bottom. Each has its own terms, linked in VOICEVOX.

### Listening

**Listening** plays a sentence and hides the text. **Recordings** chooses between the premade sentences (see
[Sentences without an AI](#sentences-without-an-ai)), read by VOICEVOX or else the browser's Japanese voice, and the word or sentence
recordings on your cards. Without any voice there are only the cards. You type what you
heard (rōmaji or kana) or what it means. Shift+Enter plays it again, Alt+Enter slower.

- Listening has its own schedule per word (`anki:<note>#listening`), also when the word was heard in its
  sentence. Due ones come first.
- Premade sentences are picked by the words on your cards: those with no more words you haven't studied than **New words per sentence** allows come first
  (`settings.sentences.newWords`, one choice for listening and translating), then this week's words (by default) and those due by ear, then ones you haven't had yet.
  When there are too few, the ones with the fewest new words follow, easy ones first. Without cards they go by the list, easy ones first. Right counts for all the words you study in the sentence, wrong only for those the AI says you missed.
- An answer listed with a premade sentence is right by itself, unless **Always do AI checking** is on. Other sentence meanings are checked by the AI when there is one, otherwise you compare them yourself. They are
  stored as `listen` answers (`dictation` when you typed what was said), not among the practice sentences, which are ones you read.
- Recordings are found by field name ("Word Audio", "Sentence Audio"; see `noteAudio` in
  `sources/anki/notes.ts`), else in the word or sentence field itself. Cards without one are left out.
- `GET /api/anki/audio?note=<id>&name=<file>` serves them. It only gives out audio files that note refers to,
  and needs a login like everything else. The browser asks AnkiConnect itself when there is no server.
- They are there if the deck was exported from Anki with its media.

## Extending

- **Add kana:** add a `row(...)` to a group in `data/kana/*.ts`. The first romaji is the one shown
  as the answer; the rest are accepted alternatives. Vocab picks new rows up automatically.
- **Add phrases:** append to `data/vocab/phrases.ts` (`npm test` checks each one is quizzable).
- **Add a mode:** create `modes/<name>/<Name>Mode.svelte` that takes `QuizModeProps`, records answers
  with `ResultTracker`, and calls `onfinish(tracker.result())`; register it in `modes/registry.ts`
  with the `skill` it tests, which decides whose schedule it moves.
  Options declared there appear as chips on the setup screen and reach the mode via `options`.
- **Add a source** (kanji meanings, numbers, …): make a setup component taking `SourceSetupProps` that
  calls `onstart(items)` with `QuizItem`s, and register it in `sources/registry.ts` and in the list in `practice/PracticeFrame.svelte`.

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
# JMdict_e.gz from http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz (frequency tags from newspapers, which only break ties)
# jpn_sentences.tsv from https://downloads.tatoeba.org/exports/per_language/jpn/ (bunzip2'd):
#   words are ordered by how many of these use them; uncommon JMdict words are kept only if at least 3 do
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

The font files in `src/assets/fonts` are from [Zen Maru Gothic](https://github.com/googlefonts/zen-marugothic), under the
[SIL Open Font License](../src/assets/fonts/OFL.txt).

Dictionary data from [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project),
© Electronic Dictionary Research and Development Group, used under
[CC BY-SA 4.0](https://www.edrdg.org/edrdg/licence.html). The generated `src/data/vocab/vocab.json`
is distributed under the same licence.

Example sentences from [Tatoeba](https://tatoeba.org), © Tatoeba contributors, used under
[CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/).

Words in stories and in the example sentences are split with
[kuromoji.js](https://github.com/takuyaa/kuromoji.js), © Takuya Asano, under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). It includes the mecab-ipadic (IPADIC)
dictionary, © Nara Institute of Science and Technology and ICOT, under the terms in its `NOTICE.md`. The
package ships with both files.

JLPT levels from [open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks) (MIT),
based on Jonathan Waller's [JLPT lists](http://www.tanos.co.uk/jlpt/) (CC BY). Only the levels are
used; meanings come from JMdict.

The dictionary pane shows results from [Jisho](https://jisho.org), which has most of them from JMdict.
