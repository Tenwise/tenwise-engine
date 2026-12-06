import { htmlToText } from '../utils/helpers.js';

import { getLimit } from './limits.js';

export function truncate(text, max) {
  return text.length > max ? text.slice(0, max) + '…' : text;
}

// A page extraction much shorter than the feed's own text is the wrong part
// of the page, such as an author box and related links (AI-11).
const EXTRACTION_SHARE = 0.6;
// Feed text shorter than this is a teaser or a stub ("Comments"): any
// extraction beats it.
export const FEED_STUB_CHARS = 800;

/**
 * The page extraction when it's the article, else null so the feed's own text
 * is used (AI-11). The reader shows the same choice, so what people read is
 * what the AI is given.
 */
export function usableExtraction(extractedContent, article) {
  if (!extractedContent) return null;
  const feed = htmlToText(article?.content || article?.summary || '');
  if (feed.length < FEED_STUB_CHARS) return extractedContent;
  return htmlToText(extractedContent).length >= feed.length * EXTRACTION_SHARE ? extractedContent : null;
}

/** Best available plain text: the extracted full text when usable, else RSS content, else summary. */
export function articleText(article, extractedContent) {
  return htmlToText(usableExtraction(extractedContent, article) || article?.content || article?.summary || '');
}

// Less text than this is too little to summarize or analyze: a title and a
// teaser, and a summary of it would be padding or made up (AI-12).
export const MIN_ARTICLE_CHARS = 500;
// Less than this is no article at all: a title and a stub (Hacker News and
// Lobsters send only "Comments"). A short post above it, such as a Mastodon
// post, can still be asked about: the chat prompt says to answer only from it.
export const MIN_CHAT_CHARS = 100;

const textLength = (article, extractedContent) => articleText(article, extractedContent).trim().length;

/** True when there's enough of the article's text to summarize or analyze. */
export const hasArticleText = (article, extractedContent) => textLength(article, extractedContent) >= MIN_ARTICLE_CHARS;

/** True when there's enough of the article's text to answer questions from. */
export const hasChatText = (article, extractedContent) => textLength(article, extractedContent) >= MIN_CHAT_CHARS;

/**
 * What the AI rail can do with this article: 'ready' (everything); 'short'
 * (a short text: chat, not summaries or analysis); 'loading' while the page is
 * still being fetched and the feed's text is too short; 'missing' when no
 * text came, or only a stub. The rail calls no model on 'missing' or
 * 'loading', so nothing is made up from a title.
 */
export function articleTextStatus(article, extractedContent, loading = false) {
  if (hasArticleText(article, extractedContent)) return 'ready';
  if (loading) return 'loading';
  return hasChatText(article, extractedContent) ? 'short' : 'missing';
}

/** Article with title/author/date header, for summaries and chat. */
export function articleContext(article, extractedContent) {
  const published = article?.publishedAt ? new Date(article.publishedAt).toDateString() : 'Unknown';
  return `Title: ${article?.title || 'Unknown'}
Author: ${article?.author || 'Unknown'}
Published: ${published}

${truncate(articleText(article, extractedContent), getLimit('article'))}`;
}
