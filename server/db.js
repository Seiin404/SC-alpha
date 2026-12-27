import "./config.js";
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
db.pragma("busy_timeout = 5000");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, mode TEXT NOT NULL CHECK(mode IN ('beginner','advanced')), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS artworks (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), image_path TEXT NOT NULL UNIQUE,
  goal_text TEXT NOT NULL, title TEXT, parent_artwork_id INTEGER REFERENCES artworks(id), created_at TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0, deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS diagnoses (
  id TEXT PRIMARY KEY NOT NULL, artwork_id INTEGER NOT NULL REFERENCES artworks(id), mode_snapshot TEXT NOT NULL,
  self_eval_json TEXT, result_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS qa_messages (
  id INTEGER PRIMARY KEY, diagnosis_id TEXT NOT NULL REFERENCES diagnoses(id), role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  content TEXT NOT NULL, focus_boxes_json TEXT NOT NULL, kb_refs_json TEXT NOT NULL, created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed', request_id TEXT
);
CREATE TABLE IF NOT EXISTS qa_locks (
  diagnosis_id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  owner_pid INTEGER
);
CREATE TABLE IF NOT EXISTS kb_cards (
  kb_id TEXT PRIMARY KEY NOT NULL, dimension TEXT NOT NULL, problem_type TEXT NOT NULL, tags_json TEXT NOT NULL, card_json TEXT NOT NULL
);`);

const tableColumns = (name) => db.prepare(`PRAGMA table_info(${name})`).all();
const CURRENT_SCHEMA_VERSION = 5;
const qaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: process.env.QA_TIMEZONE || "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const qaDateKey = (value) => qaDateFormatter.format(new Date(value));

const migrate = db.transaction(() => {
  const artworkColumns = tableColumns("artworks");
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
  if (!artworkColumns.some((column) => column.name === "deleted_at"))
    db.exec("ALTER TABLE artworks ADD COLUMN deleted_at TEXT");
  // hidden 也可能只是“最后一条诊断被删除”，不等同于永久删除。
  // 仅撤销旧版 v4 迁移曾把 hidden 行统一标成 deleted_at=created_at 的误标。
  db.prepare(
    "UPDATE artworks SET deleted_at=NULL WHERE hidden=1 AND deleted_at=created_at",
  ).run();

  if (!tableColumns("users").some((column) => column.name === "tone"))
    db.exec("ALTER TABLE users ADD COLUMN tone TEXT");

  const qaColumns = tableColumns("qa_messages");
  if (!qaColumns.some((column) => column.name === "status"))
    db.exec(
      "ALTER TABLE qa_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'completed'",
    );
  if (!qaColumns.some((column) => column.name === "request_id"))
    db.exec("ALTER TABLE qa_messages ADD COLUMN request_id TEXT");

  if (!tableColumns("qa_locks").some((column) => column.name === "owner_pid"))
    db.exec("ALTER TABLE qa_locks ADD COLUMN owner_pid INTEGER");

  db.exec(`
    CREATE TABLE IF NOT EXISTS qa_requests (
      request_id TEXT PRIMARY KEY NOT NULL,
      diagnosis_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      day_key TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','completed','failed','cancelled')),
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS qa_requests_diagnosis ON qa_requests(diagnosis_id);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS qa_daily_usage (
      user_id INTEGER NOT NULL,
      usage_date TEXT NOT NULL,
      reserved_count INTEGER NOT NULL DEFAULT 0,
      completed_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, usage_date)
    );
  `);

  // 旧版没有 request_id/status 的孤立 user 行不能作为已完成次数计入额度。
  db.prepare(
    `UPDATE qa_messages
     SET status='cancelled'
     WHERE role='user' AND request_id IS NULL AND status='completed'
       AND NOT EXISTS (
         SELECT 1 FROM qa_messages a
         WHERE a.diagnosis_id=qa_messages.diagnosis_id
           AND a.role='assistant' AND a.id>qa_messages.id
           AND NOT EXISTS (
             SELECT 1 FROM qa_messages b
             WHERE b.diagnosis_id=qa_messages.diagnosis_id
               AND b.role='user' AND b.id>qa_messages.id AND b.id<a.id
           )
       )`,
  ).run();

  // 即使 qa_daily_usage 已存在，也要按当前完成的问答补齐缺失/被低估的日期。
  // 已删除报告留下的合法高计数用 MAX 保留，不直接覆盖原账本。
  {
    const rows = db
      .prepare(
        `SELECT a.user_id, q.created_at FROM qa_messages q
         JOIN diagnoses d ON d.id=q.diagnosis_id
         JOIN artworks a ON a.id=d.artwork_id
         WHERE q.role='user' AND q.status='completed'`,
      )
      .all();
    const counts = new Map();
    for (const row of rows) {
      const key = `${row.user_id}\u0000${qaDateKey(row.created_at)}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const insert = db.prepare(
      `INSERT INTO qa_daily_usage (user_id, usage_date, reserved_count, completed_count)
       VALUES (?, ?, 0, ?)
       ON CONFLICT(user_id, usage_date) DO UPDATE SET
         completed_count=MAX(qa_daily_usage.completed_count, excluded.completed_count)`,
    );
    for (const [key, count] of counts) {
      const [user, date] = key.split("\u0000");
      insert.run(Number(user), date, count);
    }
  }
  db.pragma(`user_version = ${CURRENT_SCHEMA_VERSION}`);
});

if (db.pragma("user_version", { simple: true }) < CURRENT_SCHEMA_VERSION)
  migrate.immediate();

export const userId = 1;
db.prepare(
  "INSERT OR IGNORE INTO users(id, username, mode, created_at, tone) VALUES (?, 'local', 'beginner', ?, 'friendly')",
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
      "SELECT 1 FROM diagnoses d JOIN artworks a ON a.id=d.artwork_id WHERE a.user_id=? AND a.deleted_at IS NULL LIMIT 1",
    )
    .get(userId);
const listing =
  db.prepare(`SELECT a.id,a.title,a.goal_text,a.parent_artwork_id,a.created_at,
  (SELECT d.mode_snapshot FROM diagnoses d WHERE d.artwork_id=a.id
   ORDER BY d.created_at ASC,d.rowid ASC LIMIT 1) AS first_diagnosis_mode
  FROM artworks a WHERE a.user_id=? AND a.hidden=0 AND a.deleted_at IS NULL ORDER BY a.created_at DESC,a.id DESC`);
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
