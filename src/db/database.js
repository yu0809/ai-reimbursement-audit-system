import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { accessSync, constants } from 'node:fs';
import { applyMigrations } from './migrations.js';
import { seedDatabase } from './seed.js';

let db;

function createDatabase() {
  const database = new DatabaseSync(config.dbPath);
  database.exec('PRAGMA foreign_keys = ON;');
  database.exec('PRAGMA journal_mode = WAL;');
  database.exec('PRAGMA synchronous = NORMAL;');
  database.exec('PRAGMA busy_timeout = 5000;');
  applyMigrations(database);
  if (config.autoSeed) {
    seedDatabase(database);
  }
  return database;
}

export function getDb() {
  if (!db) {
    db = createDatabase();
  }
  return db;
}

export function query(sql, params = []) {
  return getDb().prepare(sql).all(...params);
}

export function one(sql, params = []) {
  return getDb().prepare(sql).get(...params);
}

export function run(sql, params = []) {
  return getDb().prepare(sql).run(...params);
}

export function transaction(callback) {
  const database = getDb();
  database.exec('BEGIN');
  try {
    const result = callback(database);
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export function resetConnection() {
  if (db) {
    db.close();
    db = null;
  }
}

export function getDatabaseHealth() {
  const database = getDb();
  const version = database.prepare('SELECT COUNT(*) AS count FROM schema_migration').get().count;
  accessSync(config.dataDir, constants.R_OK | constants.W_OK);
  accessSync(config.uploadsDir, constants.R_OK | constants.W_OK);
  return {
    dbPath: config.dbPath,
    migrationsApplied: version,
    writable: true
  };
}
