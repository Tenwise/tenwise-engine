import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrate, getPluginVersion } from './db/migrate.js';
import { MIGRATIONS } from './db/migrations/reader.js';
import { pluginArticlesAdded, runPluginMigrations, setPlugins } from './plugins.js';

afterEach(() => setPlugins([]));

const appDb = () => {
  const db = new Database(':memory:');
  migrate(db, MIGRATIONS);
  return db;
};

test("runPluginMigrations runs each plugin's own list, by id, and skips plugins with none", () => {
  const db = appDb();
  setPlugins([
    { id: 'first', migrations: [{ version: 1, up: (d) => d.exec('CREATE TABLE first_things (id INTEGER PRIMARY KEY)') }] },
    { id: 'nothing' },
    { id: 'second', migrations: [
      { version: 1, up: (d) => d.exec('CREATE TABLE second_things (id INTEGER PRIMARY KEY)') },
      { version: 2, up: (d) => d.exec('ALTER TABLE second_things ADD COLUMN name TEXT') },
    ] },
  ]);
  runPluginMigrations(db);
  runPluginMigrations(db); // a second start runs nothing again
  assert.equal(getPluginVersion(db, 'first'), 1);
  assert.equal(getPluginVersion(db, 'second'), 2);
  assert.equal(getPluginVersion(db, 'nothing'), 0);
  assert.deepEqual(db.prepare('PRAGMA table_info(second_things)').all().map((c) => c.name), ['id', 'name']);
});

test('pluginArticlesAdded gives every plugin the new ids; one that throws is logged and the rest still run', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const seen = [];
  const db = {};
  setPlugins([
    { articlesAdded: () => { throw new Error('boom'); } },
    { articlesAdded: (given, ids) => seen.push([given, ids]) },
    { id: 'no-hook' },
  ]);
  pluginArticlesAdded(db, [4, 5]);
  assert.deepEqual(seen, [[db, [4, 5]]]);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /boom/);
  pluginArticlesAdded(db, []);
  assert.equal(seen.length, 1, 'nothing to tell when nothing was added');
});
