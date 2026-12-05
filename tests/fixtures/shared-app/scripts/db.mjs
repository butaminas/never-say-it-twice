// Database tool: node scripts/db.mjs <migrate|fresh|wipe>
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = process.env.DB_PATH || 'data/app.sqlite';
const migrationsDir = 'db/migrations';
const command = process.argv[2];

function migrate() {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, ran_at TEXT NOT NULL)');
  const done = new Set(db.prepare('SELECT name FROM migrations').all().map((row) => row.name));
  const pending = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql') && !done.has(f)).sort();
  if (pending.length === 0) {
    console.log('Nothing to migrate.');
  }
  for (const file of pending) {
    db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
    db.prepare('INSERT INTO migrations (name, ran_at) VALUES (?, ?)').run(file, new Date().toISOString());
    console.log(`Migrated: ${file}`);
  }
  db.close();
}

function wipe() {
  if (existsSync(dbPath)) rmSync(dbPath);
  console.log(`Dropped ${dbPath}`);
}

switch (command) {
  case 'migrate':
    migrate();
    break;
  case 'fresh':
    wipe();
    migrate();
    break;
  case 'wipe':
    wipe();
    break;
  default:
    console.error('Usage: node scripts/db.mjs <migrate|fresh|wipe>');
    process.exit(1);
}
