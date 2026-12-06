// Message builders for the single-article AI tasks (summary, chat), plus a
// helper that runs a task to completion. Components stream tokens themselves
// when they need live output.
import { streamChat } from '../utils/api.js';
import { buildSystemPrompt, voiceInstructions } from './voice.js';
import { articleContext, hasArticleText } from './context.js';
import { getPrompt } from './promptRegistry.js';
import { GROUNDING, SHORT_TEXT } from './prompts.js';

// The system prompt for a single-article task: the prompt, the reader's voice,
// then the rule to stay within the article (GROUNDING), which goes last so
// neither can override it. The rail sends no task without the article's text
// (articleTextStatus in context.js); the rule is for whatever gets through.
const groundedPrompt = (id, voice) => buildSystemPrompt(getPrompt(id), voice) + GROUNDING;

// `voice` (voice.js) defaults to the reader's; tests pass their own.
export function summaryMessages(article, extractedContent, voice = voiceInstructions()) {
  return [
    { role: 'system', content: groundedPrompt('summary', voice) },
    { role: 'user', content: articleContext(article, extractedContent) },
  ];
}

// Chat may run on a short text (articleTextStatus 'short'); the model is told it's short.
export function chatMessages(article, extractedContent, history, voice = voiceInstructions()) {
  const short = hasArticleText(article, extractedContent) ? '' : SHORT_TEXT;
  const system = `${groundedPrompt('chat', voice)}${short}\n\nARTICLE:\n${articleContext(article, extractedContent)}`;
  return [{ role: 'system', content: system }, ...history];
}

// `stop` is an AbortSignal (preferred: it also cancels the request) or a
// function returning true once the caller wants to stop.
const stopCheck = (stop) => (typeof stop === 'function' ? stop : () => Boolean(stop?.aborted));
const signalOf = (stop) => (typeof stop === 'function' ? undefined : stop);

// Yields the model's tokens until done or stopped; a stop is not an error.
// `options` is streamChat's (src/utils/api.js): { purpose }.
async function* tokensUntilStopped(model, messages, stop, options) {
  const stopped = stopCheck(stop);
  try {
    for await (const token of streamChat(model, messages, signalOf(stop), options)) {
      if (stopped()) return;
      yield token;
    }
  } catch (err) {
    if (!stopped()) throw err;
  }
}

/** Streams a task's tokens to onToken until done or stopped (see stopCheck). */
export async function streamTokens(model, messages, onToken, stop) {
  for await (const token of tokensUntilStopped(model, messages, stop)) onToken(token);
}

/** streamTokens for a summary: an engine may answer it with a smaller model. */
export async function streamSummaryTokens(model, messages, onToken, stop) {
  for await (const token of tokensUntilStopped(model, messages, stop, { purpose: 'summary' })) onToken(token);
}

/** Runs a task and returns the full response, or what arrived before a stop. */
export async function collectResponse(model, messages, stop, options) {
  let response = '';
  for await (const token of tokensUntilStopped(model, messages, stop, options)) response += token;
  return response;
}
