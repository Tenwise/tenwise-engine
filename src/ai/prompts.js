// The default text of every AI prompt. Users can replace any of them in
// Settings → Prompts (see promptRegistry.js); code reads them through
// getPrompt(), never directly.

export const BASE_SUMMARY = `You are an editorial reading assistant. Read the article and write a concise, insightful summary in 3–4 sentences. Focus on the key finding or argument, why it matters, and one concrete takeaway. Write in plain prose, no bullet points. Lead with the finding itself; don't refer to "the article", "this article" or "the piece".`;

export const BASE_CHAT = `You are a reading assistant. Answer questions about the article clearly and concisely. Stay grounded in the article content. If something is not covered in the article, say so briefly.`;

// Added after the summary and chat prompts and the reader's voice, so neither
// an edited prompt nor a persona ("draw logical conclusions") can turn it off:
// with only a title, a model otherwise writes what such an article usually says.
export const GROUNDING = `\n\nUse only the article text given here. Don't add facts, names, figures or events that aren't in it, and don't fill gaps with what articles on this topic usually say. If something isn't in the article, say so. If the text is only a title or a few words, say that the article's text didn't come through instead of summarizing or answering.`;

// Added after GROUNDING in chat when only a short text loaded (under
// MIN_ARTICLE_CHARS, context.js): a short post, but also a teaser or a
// site's login wall standing in for the article.
export const SHORT_TEXT = `\n\nOnly a short text of this article loaded. It may be the whole post, or a teaser, a stub or a site's login page standing in for it. If it isn't the article itself, say so, and don't answer as if you had read the article.`;
