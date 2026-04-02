import { existsSync, rmSync } from 'node:fs';
import { config } from '../config.js';
import { resetConnection } from '../db/database.js';

resetConnection();

if (existsSync(config.dbPath)) {
  rmSync(config.dbPath);
}

if (existsSync(config.uploadsDir)) {
  rmSync(config.uploadsDir, { recursive: true, force: true });
}
