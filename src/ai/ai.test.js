import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText } from '../utils/helpers.js';
import { buildSystemPrompt } from './voice.js';
import { BASE_SUMMARY, BASE_CHAT, GROUNDING, SHORT_TEXT } from './prompts.js';
import { MIN_ARTICLE_CHARS, MIN_CHAT_CHARS, articleContext, articleText, articleTextStatus, hasArticleText, hasChatText, usableExtraction } from './context.js';
import { summaryMessages, chatMessages } from './tasks.js';

// ── Legacy reference implementations, copied verbatim from v1.4.0 ──────────
// The AI layer refactor must produce byte-identical prompts.
/* eslint-disable */
const LEGACY = (() => {
const BASE_SUMMARY = `You are an editorial reading assistant. Read the article and write a concise, insightful summary in 3–4 sentences. Focus on the key finding or argument, why it matters, and one concrete takeaway. Write in plain prose, no bullet points. Do not start with "This article".`;
const BASE_CHAT = `You are a reading assistant. Answer questions about the article clearly and concisely. Stay grounded in the article content. If something is not covered in the article, say so briefly.`;
function legacyArticleContext(article, extractedContent) {
  const content = htmlToText(extractedContent || article?.content || article?.summary || '');
  const truncated = content.length > 6000 ? content.slice(0, 6000) + '…' : content;
  return `Title: ${article?.title || 'Unknown'}
Author: ${article?.author || 'Unknown'}
Published: ${article?.publishedAt ? new Date(article.publishedAt).toDateString() : 'Unknown'}

${truncated}`;
}

  return { BASE_SUMMARY, BASE_CHAT, legacyArticleContext };
})();
/* eslint-enable */

// AI-13 changed one sentence of the summary instruction; the rest is still v1.4.0.
const AI13 = (text) => text
  .replace('Do not start with "This article".', 'Lead with the finding itself; don\'t refer to "the article", "this article" or "the piece".')
  .replace("Do not start with 'This article'.", "Lead with the finding itself; don't refer to 'the article' or 'this article'.");
for (const [k, v] of Object.entries(LEGACY)) if (typeof v === 'string') LEGACY[k] = AI13(v);


// What a voice plugin adds after a system prompt (voice.js).
const VOICE = '\n\nTone: Be brief.';
const article = {
  id: 1, title: 'Cloud costs', author: 'A. Writer', publishedAt: '2026-10-01T10:00:00Z', link: 'https://e.com/a', feedTitle: 'Infra Weekly',
  content: `<p>${'Body text. '.repeat(900)}</p>`, summary: '<p>Short summary</p>',
};

test('prompts are byte-identical to v1.4.0', () => {
  assert.equal(BASE_SUMMARY, LEGACY.BASE_SUMMARY);
  assert.equal(BASE_CHAT, LEGACY.BASE_CHAT);
});

// The rule to stay within the article goes after the prompt and the voice,
// so neither can override it; everything else is still v1.4.0.
const grounded = (prompt, voice) => buildSystemPrompt(prompt, voice) + GROUNDING;

test('single-article messages match v1.4.0, with the rule to stay within the article last', () => {
  // An extraction at least as long as the feed's text is used as before (AI-11).
  const extracted = `<article>${'Extracted full text. '.repeat(500)}</article>`;
  for (const ex of [undefined, extracted]) {
    const ctx = LEGACY.legacyArticleContext(article, ex);
    assert.equal(articleContext(article, ex), ctx);
    assert.deepEqual(summaryMessages(article, ex, VOICE), [
      { role: 'system', content: grounded(LEGACY.BASE_SUMMARY, VOICE) },
      { role: 'user', content: ctx },
    ]);
    const history = [{ role: 'user', content: 'Why?' }];
    assert.deepEqual(chatMessages(article, ex, history, VOICE), [
      { role: 'system', content: `${grounded(LEGACY.BASE_CHAT, VOICE)}\n\nARTICLE:\n${ctx}` },
      ...history,
    ]);
  }
});

test('without a voice plugin, prompts go as written, then the rule', () => {
  assert.equal(summaryMessages(article)[0].content, LEGACY.BASE_SUMMARY + GROUNDING);
});

test('the rule tells the model to answer only from the article and to say when text is missing', () => {
  assert.match(GROUNDING, /only the article text/);
  assert.match(GROUNDING, /isn't in the article, say so/);
  assert.match(GROUNDING, /only a title/);
  // After a persona that says "draw logical conclusions", the rule has the last word.
  const persona = '\n\nPerspective: draw logical conclusions.';
  for (const system of [summaryMessages(article, null, persona)[0].content, chatMessages(article, null, [], persona)[0].content]) {
    assert.ok(system.indexOf(GROUNDING) > system.indexOf(persona));
  }
});

// A Hacker News item whose page didn't load: the feed's text is only
// "Comments", and Tenwise AI wrote a summary from the title. The rail now
// sends nothing and says why; a short real post or a loaded page goes as before.
const hnItem = {
  title: 'The US Lock of the Web: Let’s Talk about Let’s Encrypt', link: 'https://ache.one/notes/the-us-lock-of-the-web',
  content: '<a href="https://news.ycombinator.com/item?id=50693812">Comments</a>',
};

test('no text, or only a title and a stub, is not enough for the AI', () => {
  assert.equal(hasArticleText({ title: 'Only a title' }, null), false);
  assert.equal(articleTextStatus({ title: 'Only a title' }, null), 'missing');
  assert.equal(articleTextStatus({ title: 'Blank', content: '<p> </p>' }, ''), 'missing');
  assert.equal(hasArticleText(hnItem, null), false);
  assert.equal(hasChatText(hnItem, null), false, 'not even a question about "Comments"');
  assert.equal(articleTextStatus(hnItem, null), 'missing');
});

// A whole short post (a Mastodon post whose link is itself) is an article:
// too short to summarize, but it can be asked about.
test('a short post can be asked about, and isn’t summarized', () => {
  const post = { title: 'A toot', content: `<p>${'Let’s Encrypt applies U.S. sanctions now. '.repeat(7)}</p>` };
  const length = articleText(post).length;
  assert.ok(length >= MIN_CHAT_CHARS && length < MIN_ARTICLE_CHARS, String(length));
  assert.equal(hasChatText(post, null), true);
  assert.equal(hasArticleText(post, null), false);
  assert.equal(articleTextStatus(post, null), 'short');
  assert.equal(articleTextStatus(post, null, true), 'loading', 'while its page loads, it waits for it');
  const justUnder = { content: `<p>${'x'.repeat(MIN_CHAT_CHARS - 1)}</p>` };
  assert.equal(articleTextStatus(justUnder, null), 'missing');
});

// X answers a fetch with its login wall, about 200 characters: enough for
// chat, so the model is told the text is short and may not be the article.
test('chat on a short text says so to the model, and a whole article goes as before', () => {
  const loginWall = { title: 'A post on X', content: '<p>Log in or sign up for X. See what’s happening and join the conversation. Continue with phone or log in with username or email. Relevant people. What’s happening. Show more.</p>' };
  assert.equal(articleTextStatus(loginWall, null), 'short');
  const system = chatMessages(loginWall, null, [], VOICE)[0].content;
  assert.ok(system.indexOf(SHORT_TEXT) > system.indexOf(GROUNDING) && system.indexOf(SHORT_TEXT) < system.indexOf('ARTICLE:'));
  assert.match(SHORT_TEXT, /login page/);
  assert.ok(!chatMessages(article, null, [], VOICE)[0].content.includes(SHORT_TEXT));
});

test('while the page is still loading, a stub waits for it', () => {
  assert.equal(articleTextStatus(hnItem, null, true), 'loading');
  assert.equal(articleTextStatus(article, null, true), 'ready', 'a whole article in the feed needs no page');
});

test('the article’s text, from the feed or the page, is enough as before', () => {
  assert.equal(articleTextStatus(article, null), 'ready');
  const page = `<article>${'Let’s Encrypt now applies U.S. sanctions in its terms. '.repeat(20)}</article>`;
  assert.equal(hasArticleText(hnItem, page), true);
  assert.equal(articleTextStatus(hnItem, page), 'ready');
  assert.match(summaryMessages(hnItem, page)[1].content, /applies U\.S\. sanctions/);
  const justEnough = { content: `<p>${'x'.repeat(MIN_ARTICLE_CHARS)}</p>` };
  assert.equal(hasArticleText(justEnough, null), true);
});


// AI-11: a GitHub Blog page whose extraction was the author box and related
// links, while the feed had the whole article.
test('a page extraction much shorter than the feed text is not used (AI-11)', () => {
  const feedArticle = { title: 'Game Off 2026', content: `<p>${'The jam runs all November and the theme is SHIFT. '.repeat(150)}</p>` };
  const authorBox = '<div>Written by Senior Program Manager. Related posts Highlights from Git 2.56.</div>';
  assert.equal(usableExtraction(authorBox, feedArticle), null);
  assert.match(articleText(feedArticle, authorBox), /theme is SHIFT/);
  assert.doesNotMatch(articleContext(feedArticle, authorBox), /Related posts/);
});

test('a full extraction is used, and any extraction beats a stub feed (AI-11)', () => {
  const longFeed = { content: `<p>${'Feed text. '.repeat(200)}</p>` };
  const fullPage = `<article>${'Page text. '.repeat(200)}</article>`;
  assert.equal(usableExtraction(fullPage, longFeed), fullPage);
  const stub = { content: '<a href="https://lobste.rs/s/x">Comments</a>' };
  assert.equal(usableExtraction('<p>Short page.</p>', stub), '<p>Short page.</p>');
  assert.equal(usableExtraction(null, stub), null);
});
