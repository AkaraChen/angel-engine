import { Database } from "bun:sqlite";
import { basename } from "node:path";
import type { ProjectRow, SessionRow } from "../services.ts";

type Binding = string | number | null;
const bindings = (row: object) => ({ ...row }) as Record<string, Binding>;

/**
 * `<dataDir>/app.db`: the index and metadata only (issue #342). Messages live
 * in `sessions/<id>/<openN>.jsonl`; the list, titles and order come from here.
 */
export class AppDb {
  readonly db: Database;

  constructor(file: string) {
    this.db = new Database(file, { create: true, strict: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        lastOpenedAt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        projectId TEXT NOT NULL REFERENCES projects(id),
        runtime TEXT NOT NULL,
        model TEXT,
        nativeSessionId TEXT,
        title TEXT,
        opens INTEGER NOT NULL DEFAULT 0,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL,
        archivedAt INTEGER
      );
      CREATE INDEX IF NOT EXISTS sessions_by_project ON sessions(projectId, updatedAt DESC);
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  close() {
    this.db.close();
  }

  // --- projects ---------------------------------------------------------------

  listProjects(): ProjectRow[] {
    return this.db.query<ProjectRow, []>("SELECT * FROM projects ORDER BY lastOpenedAt DESC").all();
  }

  project(id: string): ProjectRow | null {
    return this.db.query<ProjectRow, [string]>("SELECT * FROM projects WHERE id = ?").get(id);
  }

  /** The project of `path`, made on first use; its `lastOpenedAt` is now. */
  openProject(path: string, now = Date.now()): ProjectRow {
    const existing = this.db.query<ProjectRow, [string]>("SELECT * FROM projects WHERE path = ?").get(path);
    if (existing) {
      this.db.query("UPDATE projects SET lastOpenedAt = ? WHERE id = ?").run(now, existing.id);
      return { ...existing, lastOpenedAt: now };
    }
    const row: ProjectRow = { id: crypto.randomUUID(), path, name: basename(path) || path, createdAt: now, lastOpenedAt: now };
    this.db
      .query("INSERT INTO projects (id, path, name, createdAt, lastOpenedAt) VALUES ($id, $path, $name, $createdAt, $lastOpenedAt)")
      .run(bindings(row));
    return row;
  }

  // --- sessions ---------------------------------------------------------------

  listSessions(projectId?: string): SessionRow[] {
    if (projectId) {
      return this.db
        .query<SessionRow, [string]>(
          "SELECT * FROM sessions WHERE projectId = ? AND archivedAt IS NULL ORDER BY updatedAt DESC",
        )
        .all(projectId);
    }
    return this.db
      .query<SessionRow, []>("SELECT * FROM sessions WHERE archivedAt IS NULL ORDER BY updatedAt DESC")
      .all();
  }

  session(id: string): SessionRow | null {
    return this.db.query<SessionRow, [string]>("SELECT * FROM sessions WHERE id = ?").get(id);
  }

  insertSession(row: SessionRow) {
    this.db
      .query(
        `INSERT INTO sessions (id, projectId, runtime, model, nativeSessionId, title, opens, createdAt, updatedAt, archivedAt)
         VALUES ($id, $projectId, $runtime, $model, $nativeSessionId, $title, $opens, $createdAt, $updatedAt, $archivedAt)`,
      )
      .run(bindings(row));
  }

  updateSession(id: string, patch: Partial<Omit<SessionRow, "id">>): SessionRow {
    const keys = Object.keys(patch) as (keyof typeof patch)[];
    if (keys.length > 0) {
      const sets = keys.map((key) => `${key} = $${key}`).join(", ");
      this.db.query(`UPDATE sessions SET ${sets} WHERE id = $id`).run(bindings({ ...patch, id }));
    }
    const row = this.session(id);
    if (!row) throw new Error(`no session ${id}`);
    return row;
  }

  // --- settings ---------------------------------------------------------------

  getSetting(key: string): unknown {
    const row = this.db.query<{ value: string }, [string]>("SELECT value FROM settings WHERE key = ?").get(key);
    return row ? JSON.parse(row.value) : undefined;
  }

  setSetting(key: string, value: unknown) {
    this.db
      .query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, JSON.stringify(value));
  }
}
