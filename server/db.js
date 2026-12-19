import Database from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const runtime =
  process.env.SKETCHCOACH_DATA_ROOT || path.join(root, "server");
export const uploads = path.join(runtime, "uploads");
for (const dir of [
  uploads,
  path.join(runtime, "data"),
  path.join(runtime, "assets/references"),
]) {
  mkdirSync(dir, { recursive: true });
}
export const db = new Database(path.join(runtime, "data/sketchcoach.sqlite"));
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, mode TEXT NOT NULL CHECK(mode IN ('beginner','advanced')), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS artworks (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), image_path TEXT NOT NULL UNIQUE,
  goal_text TEXT NOT NULL, title TEXT, parent_artwork_id INTEGER REFERENCES artworks(id), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS diagnoses (
  id TEXT PRIMARY KEY NOT NULL, artwork_id INTEGER NOT NULL REFERENCES artworks(id), mode_snapshot TEXT NOT NULL,
  self_eval_json TEXT, result_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS qa_messages (
  id INTEGER PRIMARY KEY, diagnosis_id TEXT NOT NULL REFERENCES diagnoses(id), role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  content TEXT NOT NULL, focus_boxes_json TEXT NOT NULL, kb_refs_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kb_cards (
  kb_id TEXT PRIMARY KEY NOT NULL, dimension TEXT NOT NULL, problem_type TEXT NOT NULL, tags_json TEXT NOT NULL, card_json TEXT NOT NULL
);`);
const artworkColumns = db.prepare("PRAGMA table_info(artworks)").all();
if (!artworkColumns.some((column) => column.name === "title"))
  db.exec("ALTER TABLE artworks ADD COLUMN title TEXT");
if (!artworkColumns.some((column) => column.name === "hidden")) {
  db.exec(
    "ALTER TABLE artworks ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0",
  );
  // 升级前就已没有诊断记录的旧作品，视为已被清空，不再出现在作品历史里。
  db.exec(
    "UPDATE artworks SET hidden=1 WHERE id NOT IN (SELECT DISTINCT artwork_id FROM diagnoses)",
  );
}
if (
  !db
    .prepare("PRAGMA table_info(users)")
    .all()
    .some((column) => column.name === "tone")
)
  db.exec("ALTER TABLE users ADD COLUMN tone TEXT");
export const userId = 1;
db.prepare(
  "INSERT OR IGNORE INTO users(id, username, mode, created_at) VALUES (?, 'local', 'beginner', ?)",
).run(userId, new Date().toISOString());
db.prepare(
  "UPDATE users SET tone='friendly' WHERE tone IS NULL OR tone NOT IN ('friendly','objective')",
).run();
const cards = JSON.parse(
  readFileSync(path.join(root, "kb_cards.sample.json"), "utf8"),
);
const seed = db.prepare(
  "INSERT INTO kb_cards VALUES (?,?,?,?,?) ON CONFLICT(kb_id) DO UPDATE SET dimension=excluded.dimension, problem_type=excluded.problem_type, tags_json=excluded.tags_json, card_json=excluded.card_json",
);
db.transaction(() => {
  for (const card of cards)
    seed.run(
      card.kb_id,
      card.dimension,
      card.problem_type,
      JSON.stringify(card.tags),
      JSON.stringify(card),
    );
})();
export const getMode = () =>
  db.prepare("SELECT mode FROM users WHERE id=?").get(userId).mode;
export const getTone = () => {
  const tone = db.prepare("SELECT tone FROM users WHERE id=?").get(userId)?.tone;
  return tone === "objective" ? "objective" : "friendly";
};
export const hasDiagnosed = () =>
  !!db
    .prepare(
      "SELECT 1 FROM diagnoses d JOIN artworks a ON a.id=d.artwork_id WHERE a.user_id=? LIMIT 1",
    )
    .get(userId);
const listing =
  db.prepare(`SELECT a.id,a.title,a.goal_text,a.parent_artwork_id,a.created_at,
  (SELECT d.mode_snapshot FROM diagnoses d WHERE d.artwork_id=a.id
   ORDER BY d.created_at ASC,d.rowid ASC LIMIT 1) AS first_diagnosis_mode
  FROM artworks a WHERE a.user_id=? AND a.hidden=0 ORDER BY a.created_at DESC,a.id DESC`);
export function history() {
  return listing
    .all(userId)
    .map((a) => ({
      ...a,
      has_diagnosis: a.first_diagnosis_mode !== null,
      image_url: "/api/artworks/" + a.id + "/image",
    }));
}
export function versions(id, all) {
  const byId = new Map(all.map((a) => [a.id, a]));
  function first(a) {
    while (a.parent_artwork_id && byId.has(a.parent_artwork_id))
      a = byId.get(a.parent_artwork_id);
    return a.id;
  }
  const family = first(byId.get(id));
  return all.filter((a) => first(a) === family);
}
