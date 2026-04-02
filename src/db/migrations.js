import { schemaSql } from './schema.js';
import { roles } from '../constants.js';

function ensureMigrationTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migration (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function applied(db, id) {
  return db.prepare('SELECT id FROM schema_migration WHERE id = ?').get(id);
}

function markApplied(db, migration) {
  db.prepare('INSERT INTO schema_migration (id, name) VALUES (?, ?)').run(migration.id, migration.name);
}

const migrations = [
  {
    id: '001-baseline',
    name: 'baseline schema',
    up(db) {
      db.exec(schemaSql);
    }
  },
  {
    id: '002-auth-session',
    name: 'auth refresh token and login attempts',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS auth_refresh_token (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          revoked_at TEXT,
          user_agent TEXT,
          ip_address TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES sys_user(id)
        );

        CREATE TABLE IF NOT EXISTS login_attempt (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL,
          ip_address TEXT NOT NULL,
          succeeded INTEGER NOT NULL DEFAULT 0,
          failure_reason TEXT,
          attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_auth_refresh_token_user ON auth_refresh_token(user_id, revoked_at);
        CREATE INDEX IF NOT EXISTS idx_login_attempt_username ON login_attempt(username, attempted_at);
      `);
    }
  },
  {
    id: '003-role-auditor',
    name: 'auditor role',
    up(db) {
      db.prepare(
        `
          INSERT OR IGNORE INTO sys_role (code, name, description, data_scope)
          SELECT ?, ?, ?, ?
          WHERE EXISTS (SELECT 1 FROM sys_role LIMIT 1)
        `
      ).run(roles.AUDITOR, '审计人员', '审计日志和只读查看', 'ALL');
    }
  }
];

export function applyMigrations(db) {
  ensureMigrationTable(db);
  for (const migration of migrations) {
    if (applied(db, migration.id)) {
      continue;
    }
    migration.up(db);
    markApplied(db, migration);
  }
}
