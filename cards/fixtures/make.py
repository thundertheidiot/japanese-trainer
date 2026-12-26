"""Makes the packages here with Anki itself: python make.py <empty directory>, with the anki package installed."""
import sys
from anki.collection import Collection, DeckIdLimit, ExportAnkiPackageOptions
W = sys.argv[1]
col = Collection(W + "/mine.anki2")
col.set_config("fsrs", True)
m = col.models.new("Kaishi 1.5k")
FIELDS = ["Word", "Word Reading", "Word Meaning", "Word Furigana", "Word Audio", "Sentence", "Sentence Meaning", "Sentence Furigana", "Sentence Audio", "Notes", "Picture"]
for f in FIELDS: col.models.add_field(m, col.models.new_field(f))
t = col.models.new_template("Card 1"); t["qfmt"] = "{{Word}}"; t["afmt"] = "{{Word Meaning}}"
col.models.add_template(m, t); col.models.add(m)
did = col.decks.id("Kaishi 1.5k")
WORDS = "犬 いぬ dog,猫 ねこ cat,水 みず water,山 やま mountain,川 かわ river,花 はな flower,空 そら sky,雨 あめ rain,雪 ゆき snow,車 くるま car,本 ほん book,耳 みみ ear,口 くち mouth,朝 あさ morning,夜 よる night,春 はる spring,夏 なつ summer,秋 あき autumn,冬 ふゆ winter,駅 えき station,森 もり forest,石 いし stone,糸 いと thread,虫 むし insect,貝 かい shell"
col.media.write_data("inu.mp3", b"not really a recording")
for i, w in enumerate(WORDS.split(",")):
    word, reading, meaning = w.split()
    n = col.new_note(col.models.by_name("Kaishi 1.5k"))
    n["Word"], n["Word Reading"], n["Word Meaning"], n["Word Furigana"] = word, reading, meaning, f"{word}[{reading}]"
    n["Sentence"], n["Sentence Meaning"] = f"<b>{word}</b>です。", f"It is a {meaning}."
    if not i: n["Word Audio"] = "[sound:inu.mp3]"
    col.add_note(n, did)
col.decks.set_current(did)
# Answers of the last days, then what those cards would look like.
for i in range(12):
    c = col.sched.getCard(); c.start_timer(); col.sched.answerCard(c, [3, 4, 1, 2][i % 4])
DAY = 86400
for k, cid in enumerate(col.find_cards("rated:1 is:review")):
    col.db.execute("update cards set due = due - ?, ivl = max(ivl, 1) where id = ?", 20 + k, cid)
    col.db.execute("update revlog set id = id - ? where cid = ?", (30 + k) * DAY * 1000, cid)
limit = DeckIdLimit(did)
for name, sched, legacy in [("scheduled", True, False), ("plain", False, False), ("legacy", True, True)]:
    col.export_anki_package(out_path=f"{W}/{name}.apkg", limit=limit, options=ExportAnkiPackageOptions(with_scheduling=sched, with_deck_configs=sched, with_media=True, legacy=legacy))
col.export_collection_package(f"{W}/whole.colpkg", include_media=True, legacy=False)
