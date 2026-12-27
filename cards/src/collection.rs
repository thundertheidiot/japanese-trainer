//! One account's collection.

use std::path::{Path, PathBuf};

use anki::collection::{Collection, CollectionBuilder};
use anki::config::BoolKey;
use anki::decks::tree::get_deck_in_tree;
use anki::decks::{DeckId, DeckKind};
use anki::error::AnkiError;
use anki::import_export::package::{import_colpkg, ImportAnkiPackageOptions, UpdateCondition};
use anki::notes::NoteId;
use anki::prelude::I18n;
use anki::ops::Op;
use anki::scheduler::answering::{CardAnswer, Rating};
use anki::scheduler::states::SchedulingStates;
use anki::search::SortMode;
use anki::timestamp::{TimestampMillis, TimestampSecs};
use anki_proto::scheduler::{custom_study_request, CustomStudyRequest};
use serde_json::{json, Map, Value};

use crate::sync;

pub struct Failure {
    pub message: String,
    /// The caller's idea of what is on screen is outdated; it should look again.
    pub conflict: bool,
}

impl Failure {
    pub fn new(message: impl Into<String>) -> Self {
        Failure { message: message.into(), conflict: false }
    }
    fn conflict(message: &str) -> Self {
        Failure { message: message.into(), conflict: true }
    }
}

impl From<AnkiError> for Failure {
    fn from(e: AnkiError) -> Self {
        // Anki marks what it filled in with invisible characters.
        Failure::new(e.message(&I18n::template_only()).replace(['\u{2068}', '\u{2069}'], ""))
    }
}

pub type Outcome = Result<Value, Failure>;

/// Any error of SQLite's; its types aren't worth depending on.
fn sql(e: impl std::fmt::Display) -> Failure {
    eprintln!("cards: {e}");
    Failure::new("Your cards could not be read.")
}

pub struct Cards {
    dir: PathBuf,
    /// Only missing while a whole collection is being replaced.
    col: Option<Collection>,
}

fn open(dir: &Path) -> Result<Collection, Failure> {
    let path = dir.join("collection.anki2");
    let is_new = !path.exists();
    std::fs::create_dir_all(dir).map_err(sql)?;
    let mut col = CollectionBuilder::new(&path).with_desktop_media_paths().build()?;
    if is_new {
        col.set_config_bool(BoolKey::Fsrs, true, false)?;
    }
    Ok(col)
}

pub fn text<'a>(params: &'a Value, name: &str) -> Result<&'a str, Failure> {
    params[name].as_str().ok_or_else(|| Failure::new(format!("Expected {name}")))
}

fn number(params: &Value, name: &str) -> Result<i64, Failure> {
    params[name].as_i64().ok_or_else(|| Failure::new(format!("Expected {name}")))
}

fn numbers(params: &Value, name: &str) -> Result<Vec<i64>, Failure> {
    params[name]
        .as_array()
        .and_then(|a| a.iter().map(Value::as_i64).collect())
        .ok_or_else(|| Failure::new(format!("Expected {name}")))
}

impl Cards {
    pub fn open(dir: &Path) -> Result<Self, Failure> {
        Ok(Cards { dir: dir.to_owned(), col: Some(open(dir)?) })
    }

    pub fn run(&mut self, action: &str, params: &Value) -> Outcome {
        match action {
            "importCollection" => return self.import_collection(text(params, "path")?),
            "sync" => return self.sync(params),
            _ => {}
        }
        if self.col.is_none() {
            self.col = Some(open(&self.dir)?);
        }
        let col = self.col.as_mut().unwrap();
        match action {
            "version" => Ok(json!(6)),
            "deckNames" => Ok(json!(deck_names(col)?)),
            "findNotes" => Ok(json!(col.search_notes_unordered(text(params, "query")?)?)),
            "findCards" => Ok(json!(col.search_cards(text(params, "query")?, SortMode::NoOrder)?)),
            "notesInfo" => numbers(params, "notes")?.into_iter().map(|id| note(col, id)).collect(),
            "cardsInfo" => numbers(params, "cards")?.into_iter().map(|id| card_info(col, id)).collect(),
            "cardReviews" => reviews(col, text(params, "deck")?, number(params, "startID")?),
            "getDeckStats" => stats(col, params),
            "decks" => decks(col),
            "newPerDay" => new_per_day(col, text(params, "deck")?, number(params, "count")?),
            "moreNew" => more_new(col, text(params, "deck")?, number(params, "count")?),
            "newLeft" => new_left(col, text(params, "deck")?),
            "queue" => {
                select(col, text(params, "deck")?)?;
                queue(col)
            }
            "answer" => answer(col, params),
            "undo" => undo(col, params),
            "importPackage" => import_package(col, params),
            "copyTo" => copy_to(col, text(params, "path")?),
            _ => Err(Failure::new("unsupported action")),
        }
    }

    /// Syncs, or says that somebody has to choose which copy to keep. `replace` is that choice: "there" or "here". `replaced`: whether
    /// the cards here are other ones now.
    fn sync(&mut self, params: &Value) -> Outcome {
        let col = match &mut self.col {
            Some(col) => col,
            None => self.col.insert(open(&self.dir)?),
        };
        let (there, here) = match sync::exchange(col, params)? {
            sync::Next::Done => return Ok(json!({ "choose": false, "replaced": false })),
            sync::Next::Replace { there, here } => (there, here),
        };
        // With no cards on one side there is nothing to lose there. If both would do without any here, neither has some.
        let choice = match (there, here) {
            (true, false) => Some("there"),
            (false, true) => Some("here"),
            _ if col.search_cards("", SortMode::NoOrder)?.is_empty() => Some("there"),
            _ => params["replace"].as_str(),
        };
        let done = match choice {
            Some("there") => sync::upload(self.col.take().unwrap(), params),
            Some("here") => {
                self.keep_copy("before-sync.anki2")?;
                sync::download(self.col.take().unwrap(), params)
            }
            _ => return Ok(json!({ "choose": true, "replaced": false })),
        };
        self.col = Some(open(&self.dir)?);
        done.map(|()| json!({ "choose": false, "replaced": choice == Some("here") }))
    }

    /// Of the collection as it is now, which is about to be replaced.
    fn keep_copy(&mut self, name: &str) -> Result<(), Failure> {
        let copy = self.dir.join(name);
        if copy.exists() {
            std::fs::remove_file(&copy).map_err(sql)?;
        }
        let path = copy.to_str().ok_or_else(|| Failure::new("Not a path"))?;
        copy_to(self.col.as_mut().unwrap(), path).map(|_| ())
    }

    /// Takes over a whole collection, as when moving here from Anki. The one before stays beside it, once.
    fn import_collection(&mut self, package: &str) -> Outcome {
        let path = self.dir.join("collection.anki2");
        if let Some(col) = self.col.take() {
            col.close(None)?;
        }
        std::fs::copy(&path, self.dir.join("before-import.anki2")).map_err(sql)?;
        // Only there to report progress to.
        let progress = CollectionBuilder::default().build()?.new_progress_handler();
        let target = path.to_str().ok_or_else(|| Failure::new("Not a path"))?;
        // It checks the new collection before it replaces the old one.
        import_colpkg(package, target, &self.dir.join("collection.media"), &self.dir.join("collection.mdb"), progress)?;
        self.col = Some(open(&self.dir)?);
        let notes = self.col.as_mut().unwrap().search_notes_unordered("")?.len();
        Ok(json!({ "found": notes, "added": notes, "updated": 0 }))
    }
}

fn deck_names(col: &mut Collection) -> Result<Vec<String>, Failure> {
    Ok(col.get_all_deck_names(false)?.into_iter().map(|(_, name)| name).collect())
}

fn deck_id(col: &mut Collection, name: &str) -> Result<DeckId, Failure> {
    col.get_deck_id(name)?.ok_or_else(|| Failure::new(format!("There is no deck called “{name}”.")))
}

/// Name of the note type, tags, and fields the way AnkiConnect has them.
type Contents = (String, Vec<String>, Map<String, Value>);

fn fields(col: &mut Collection, id: NoteId) -> Result<Option<Contents>, Failure> {
    // Read directly: the library keeps its way of loading a note to itself.
    let row = {
        let mut statement = col.storage.db().prepare_cached("SELECT mid, tags, flds FROM notes WHERE id = ?").map_err(sql)?;
        let mut rows = statement.query([id.0]).map_err(sql)?;
        match rows.next().map_err(sql)? {
            None => return Ok(None),
            Some(r) => (r.get::<_, i64>(0).map_err(sql)?, r.get::<_, String>(1).map_err(sql)?, r.get::<_, String>(2).map_err(sql)?),
        }
    };
    let (notetype, tags, values) = row;
    let notetype = col.get_notetype(notetype.into())?.ok_or_else(|| Failure::new("A note has no note type."))?;
    let fields = notetype.fields.iter().zip(values.split('\x1f')).enumerate();
    let fields = fields.map(|(order, (field, value))| (field.name.clone(), json!({ "value": value, "order": order }))).collect();
    Ok(Some((notetype.name.clone(), tags.split_whitespace().map(str::to_owned).collect(), fields)))
}

/// Like AnkiConnect, `{}` for one there isn't.
fn note(col: &mut Collection, id: i64) -> Outcome {
    Ok(match fields(col, NoteId(id))? {
        None => json!({}),
        Some((model, tags, fields)) => json!({ "noteId": id, "modelName": model, "tags": tags, "fields": fields }),
    })
}

fn card_info(col: &mut Collection, id: i64) -> Outcome {
    let row = {
        let mut statement = col.storage.db().prepare_cached("SELECT nid, ivl, lapses, reps FROM cards WHERE id = ?").map_err(sql)?;
        let mut rows = statement.query([id]).map_err(sql)?;
        match rows.next().map_err(sql)? {
            None => return Ok(json!({})),
            Some(r) => [r.get::<_, i64>(0), r.get(1), r.get(2), r.get(3)].into_iter().collect::<Result<Vec<_>, _>>().map_err(sql)?,
        }
    };
    let fields = fields(col, NoteId(row[0]))?.map(|(_, _, f)| f);
    Ok(json!({ "cardId": id, "note": row[0], "interval": row[1], "lapses": row[2], "reps": row[3], "fields": fields }))
}

/// Anki's log for the cards of one deck, without its subdecks.
fn reviews(col: &mut Collection, deck: &str, after: i64) -> Outcome {
    let deck = deck_id(col, deck)?;
    let mut statement = col
        .storage
        .db()
        .prepare_cached(
            "SELECT id, cid, usn, ease, ivl, lastIvl, factor, time, type FROM revlog
             WHERE id > ?1 AND cid IN (SELECT id FROM cards WHERE CASE odid WHEN 0 THEN did ELSE odid END = ?2)",
        )
        .map_err(sql)?;
    let rows = statement
        .query_map([after, deck.0], |r| (0..9).map(|i| r.get::<_, i64>(i)).collect::<Result<Vec<_>, _>>())
        .map_err(sql)?;
    Ok(json!(rows.collect::<Result<Vec<_>, _>>().map_err(sql)?))
}

/// What is left today, as in Anki's list of decks. It selects none of them: that would end undoing the last answer.
fn stats(col: &mut Collection, params: &Value) -> Outcome {
    let tree = col.deck_tree(Some(TimestampSecs::now()))?;
    let mut out = Map::new();
    for name in params["decks"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        let id = deck_id(col, name)?;
        // Anki leaves out the default deck while it's empty.
        let left = get_deck_in_tree(tree.clone(), id).unwrap_or_default();
        out.insert(id.to_string(), json!({ "deck_id": id.0, "name": name, "new_count": left.new_count, "learn_count": left.learn_count, "review_count": left.review_count }));
    }
    Ok(Value::Object(out))
}

/// Decks with cards of their own or below them, how many, and how much they were reviewed lately: in the month before the newest review.
fn decks(col: &mut Collection) -> Outcome {
    const MONTH: i64 = 30 * 24 * 60 * 60 * 1000;
    let mut out = vec![];
    for name in deck_names(col)? {
        let id = deck_id(col, &name)?;
        let ids = col.get_deck_and_child_names(id)?;
        let mut cards = 0;
        let mut recent = 0;
        for (id, _) in ids {
            let mut statement = col.storage.db().prepare_cached("SELECT COUNT(*) FROM cards WHERE did = ?1 OR odid = ?1").map_err(sql)?;
            cards += statement.query_row([id.0], |r| r.get::<_, i64>(0)).map_err(sql)?;
            let mut statement = col
                .storage
                .db()
                .prepare_cached(
                    "SELECT COUNT(*) FROM revlog WHERE ease > 0 AND id > (SELECT MAX(id) FROM revlog) - ?2
                     AND cid IN (SELECT id FROM cards WHERE did = ?1 OR odid = ?1)",
                )
                .map_err(sql)?;
            recent += statement.query_row([id.0, MONTH], |r| r.get::<_, i64>(0)).map_err(sql)?;
        }
        if cards == 0 {
            continue;
        }
        let deck = col.get_deck(id)?.ok_or_else(|| Failure::new("The deck is gone."))?;
        let own = match &deck.kind {
            DeckKind::Normal(d) => d.new_limit,
            DeckKind::Filtered(_) => None,
        };
        let preset = match deck.config_id() {
            Some(c) => col.get_deck_config(c, true)?.map(|c| c.inner.new_per_day),
            None => None,
        };
        out.push(json!({ "id": id.0, "name": name, "cards": cards, "recent": recent, "newPerDay": own.or(preset) }));
    }
    Ok(json!(out))
}

/// A limit for this deck alone, whatever other decks share its options.
fn new_per_day(col: &mut Collection, deck: &str, count: i64) -> Outcome {
    let id = deck_id(col, deck)?;
    let mut deck = (*col.get_deck(id)?.ok_or_else(|| Failure::new("The deck is gone."))?).clone();
    match &mut deck.kind {
        DeckKind::Normal(d) => d.new_limit = Some(count.clamp(0, 9999) as u32),
        DeckKind::Filtered(_) => return Err(Failure::new("A filtered deck has no limit for new cards.")),
    }
    col.update_deck(&mut deck)?;
    decks(col)
}

/// Has this many new cards left for today, whatever was studied already, as far as there are any. The limit of the coming days stays.
/// Asking again before studying them adds none.
fn more_new(col: &mut Collection, deck: &str, count: i64) -> Outcome {
    let id = deck_id(col, deck)?;
    let count = count.clamp(1, 9999) as i32;
    let today = col.timing_today()?.days_elapsed;
    let ignore_reviews = col.get_config_bool(BoolKey::NewCardsIgnoreReviewLimit);
    // Decks below have limits of their own. The one on top keeps all of them together to the count.
    for (id, _) in col.get_deck_and_child_names(id)? {
        let deck = col.get_deck(id)?.ok_or_else(|| Failure::new("The deck is gone."))?;
        let (DeckKind::Normal(d), Some(preset)) = (&deck.kind, deck.config_id()) else { continue };
        let preset = col.get_deck_config(preset, true)?.ok_or_else(|| Failure::new("The deck has no options."))?.inner;
        let of_today = |l: Option<anki::decks::NormalDeckDayLimit>| l.filter(|l| l.today == today).map(|l| l.limit);
        let new_limit = of_today(d.new_limit_today).or(d.new_limit).unwrap_or(preset.new_per_day) as i32;
        let review_limit = of_today(d.review_limit_today).or(d.review_limit).unwrap_or(preset.reviews_per_day) as i32;
        let (new, reviews) = if deck.common.last_day_studied == today { (deck.common.new_studied, deck.common.review_studied) } else { (0, 0) };
        // The way Anki works it out.
        let mut left = new_limit - new;
        if !ignore_reviews {
            left = left.min(review_limit - reviews - new);
        }
        if left < count {
            let value = Some(custom_study_request::Value::NewLimitDelta(count - left));
            col.custom_study(CustomStudyRequest { deck_id: id.0, value })?;
        }
    }
    select(col, deck)?;
    queue(col)
}

/// New cards that are still to come, on any day.
fn new_left(col: &mut Collection, deck: &str) -> Outcome {
    let id = deck_id(col, deck)?;
    let is_normal = col.get_deck(id)?.is_some_and(|d| matches!(d.kind, DeckKind::Normal(_)));
    if !is_normal {
        return Ok(json!(0));
    }
    let left = col.custom_study_defaults(id)?;
    Ok(json!(left.available_new + left.available_new_in_children))
}

fn select(col: &mut Collection, deck: &str) -> Result<(), Failure> {
    let id = deck_id(col, deck)?;
    // Only when needed, as it can be undone too and would come before the answers.
    if col.get_current_deck()?.id != id {
        col.set_current_deck(id)?;
    }
    Ok(())
}

/// Newest review of a card, 0 for none.
fn last_review(col: &Collection, card: i64) -> Result<i64, Failure> {
    let mut statement = col.storage.db().prepare_cached("SELECT COALESCE(MAX(id), 0) FROM revlog WHERE cid = ?").map_err(sql)?;
    statement.query_row([card], |r| r.get(0)).map_err(sql)
}

fn describe(col: &mut Collection, id: i64, note: NoteId, states: &SchedulingStates) -> Outcome {
    let (_, _, fields) = fields(col, note)?.ok_or_else(|| Failure::new("A card has no note."))?;
    let mut fields: Vec<_> = fields.into_iter().collect();
    fields.sort_by_key(|(_, f)| f["order"].as_i64());
    let fields: Vec<_> = fields.into_iter().map(|(name, f)| json!({ "name": name, "value": f["value"] })).collect();
    let intervals: Vec<_> = col.describe_next_states(states)?.iter().map(|s| s.replace(['\u{2068}', '\u{2069}'], "")).collect();
    Ok(json!({ "cardId": id, "fields": fields, "intervals": intervals, "log": last_review(col, id)? }))
}

/// The card to show now and what is left, for the deck that is selected.
fn queue(col: &mut Collection) -> Outcome {
    let q = col.get_queued_cards(1, false)?;
    let card = match q.cards.first() {
        Some(c) => describe(col, c.card.id().0, c.card.note_id(), &c.states)?,
        None => Value::Null,
    };
    Ok(json!({ "card": card, "counts": { "new": q.new_count, "learning": q.learning_count, "review": q.review_count } }))
}

/// Answers the card that is first in line, if that is still the one that was shown, and shows the next.
fn answer(col: &mut Collection, params: &Value) -> Outcome {
    let (id, log) = (number(params, "cardId")?, number(params, "log")?);
    select(col, text(params, "deck")?)?;
    let q = col.get_queued_cards(1, false)?;
    let shown = q.cards.first().filter(|c| c.card.id().0 == id);
    let Some(shown) = shown else {
        return Err(Failure::conflict("Another card has come first since, so your answer was not counted."));
    };
    if last_review(col, id)? != log {
        return Err(Failure::conflict("This card was already answered, so your answer was not counted."));
    }
    let (rating, new_state) = match number(params, "grade")? {
        1 => (Rating::Again, shown.states.again),
        2 => (Rating::Hard, shown.states.hard),
        3 => (Rating::Good, shown.states.good),
        4 => (Rating::Easy, shown.states.easy),
        _ => return Err(Failure::new("Expected a grade from 1 to 4")),
    };
    col.answer_card(&mut CardAnswer {
        card_id: shown.card.id(),
        current_state: shown.states.current,
        new_state,
        rating,
        answered_at: TimestampMillis::now(),
        milliseconds_taken: number(params, "took")?.clamp(0, i64::from(u32::MAX)) as u32,
        custom_data: None,
        from_queue: true,
    })?;
    let mut next = queue(col)?;
    next["answered"] = json!(last_review(col, id)?);
    Ok(next)
}

/// Takes back the answer that was logged as `log`, if it was the last thing that happened.
fn undo(col: &mut Collection, params: &Value) -> Outcome {
    select(col, text(params, "deck")?)?;
    let is_last = matches!(col.undo_status().undo, Some(Op::AnswerCard));
    if !is_last || last_review(col, number(params, "cardId")?)? != number(params, "log")? {
        return Err(Failure::conflict("This answer can't be undone any more."));
    }
    col.undo()?;
    queue(col)
}

fn import_package(col: &mut Collection, params: &Value) -> Outcome {
    let schedule = params["schedule"].as_bool().unwrap_or(false);
    let done = col.import_apkg(
        text(params, "path")?,
        ImportAnkiPackageOptions {
            merge_notetypes: false,
            update_notes: UpdateCondition::IfNewer as i32,
            update_notetypes: UpdateCondition::IfNewer as i32,
            with_scheduling: schedule,
            with_deck_configs: schedule,
        },
    )?;
    let log = done.output;
    Ok(json!({ "found": log.found_notes, "added": log.new.len(), "updated": log.updated.len() }))
}

/// A complete copy in a new file, also while the collection is in use.
fn copy_to(col: &mut Collection, path: &str) -> Outcome {
    col.storage.db().execute("VACUUM INTO ?", [path]).map_err(sql)?;
    Ok(Value::Null)
}
