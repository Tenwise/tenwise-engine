import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

let reader;
let pages;
let plugins;
before(async () => {
  // Point the db layer at a throwaway directory before it opens anything.
  process.env.TENWISE_DATA_DIR = mkdtempSync(join(tmpdir(), 'tenwise-bulk-'));
  reader = await import('./reader.js');
  pages = await import('./articlePages.js');
  plugins = await import('../plugins.js');
});

test("bulkInsertArticles tells plugins the new articles' ids, and a plugin that fails never fails the insert", (t) => {
  t.mock.method(console, 'warn', () => {});
  const told = [];
  plugins.setPlugins([{ articlesAdded: () => { throw new Error('boom'); } }, { articlesAdded: (db, ids) => told.push(ids) }]);
  try {
    const feed = reader.createFeed({ title: 'Told', url: 'https://told.example/rss' });
    const items = [{ guid: 't1', title: 'One', summary: '', content: '' }, { guid: 't2', title: 'Two', summary: '', content: '' }];
    assert.equal(reader.bulkInsertArticles(feed.id, items), 2);
    assert.equal(reader.bulkInsertArticles(feed.id, items), 0, 'nothing new the second time');
    const ids = pages.getArticlePage('feed', feed.id).articles.map((a) => a.id).sort((a, b) => a - b);
    assert.deepEqual(told, [ids]);
  } finally {
    plugins.setPlugins([]);
  }
});

test('bulk updates work past SQLite\'s 32,766-variable limit', () => {
  const feed = reader.createFeed({ title: 'Big', url: 'https://big.example/rss' });
  const items = Array.from({ length: 40000 }, (_, i) => ({ guid: `g${i}`, title: `Item ${i}`, summary: '', content: '' }));
  assert.equal(reader.bulkInsertArticles(feed.id, items), 40000);
  const ids = pages.getArticlePage('feed', feed.id).articles.map((a) => a.id);
  assert.doesNotThrow(() => reader.bulkUpdateArticles(ids, { isRead: 1 }));
  assert.equal(pages.getArticlePage('feed', feed.id).articles.filter((a) => !a.isRead).length, 0);
});

test('read and bookmark flags accept booleans', () => {
  const feed = reader.createFeed({ title: 'Flags', url: 'https://flags.example/rss' });
  reader.bulkInsertArticles(feed.id, [{ guid: 'f1', title: 'F', summary: '', content: '' }]);
  const [article] = pages.getArticlePage('feed', feed.id).articles;
  assert.equal(reader.updateArticle(article.id, { isBookmarked: true }).isBookmarked, 1);
  reader.bulkUpdateArticles([article.id], { isRead: true, isBookmarked: false });
  const updated = reader.getArticleById(article.id);
  assert.equal(updated.isRead, 1);
  assert.equal(updated.isBookmarked, 0);
});
