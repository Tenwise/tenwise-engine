import { useRef, useState } from 'react';
import { HiOutlineArrowPath, HiOutlineArrowTopRightOnSquare, HiOutlineDocumentText, HiOutlineSparkles, HiOutlineXMark } from 'react-icons/hi2';
import { cn } from '@/lib/utils';
import { articleTextStatus } from '../../ai/context.js';
import { nanoNeedsDownload } from '../../ai/models.js';
import { pluginsOf } from '../../plugins/index.js';
import { fetchAIModels } from '../../utils/api.js';
import { NanoDownloadNotice } from '../ollama/NanoSetup.jsx';
import { NoAIEngine } from '../ollama/NoAIEngine.jsx';
import ResizableHandle from '../shell/ResizableHandle.jsx';
import VoiceStrips from './VoiceStrips.jsx';
import AskBar from './AskBar.jsx';
import ChatTab from './ChatTab.jsx';
import HighlightsTab from './HighlightsTab.jsx';
import { RailAction } from './parts.jsx';
import ModelPicker from './ModelPicker.jsx';
import SummaryTab from './SummaryTab.jsx';
import { useAIModels } from './useAIModels.js';
import { useArticleChat } from './useArticleChat.js';
import { useArticleSummary } from './useArticleSummary.js';
import { Spinner } from '@/components/ui/spinner';

// Tabs plugins add (src/plugins/index.js), such as Analysis, go after Summary.
const PLUGIN_TABS = pluginsOf('railTabs');
const TABS = [
  { id: 'summary', label: 'Summary' },
  ...PLUGIN_TABS.map(({ id, label }) => ({ id, label })),
  { id: 'chat', label: 'Chat' },
  { id: 'highlights', label: 'Highlights' },
];

function Header({ ai, onClose }) {
  return (
    <div className="flex h-[var(--pane-header-height)] shrink-0 items-center gap-2 border-b border-border pr-2 pl-4">
      <HiOutlineSparkles className="size-4 text-primary" />
      <h2 className="m-0 mr-auto text-[13.5px] font-semibold text-foreground">AI</h2>
      {!ai.checked && <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Spinner className="size-3 border-[1.5px]" /> checking</span>}
      {ai.ready && <ModelPicker models={ai.models} selectedModel={ai.selectedModel} onSelect={ai.setSelectedModel} />}
      <button type="button" onClick={onClose} title="Close AI rail (a)" aria-label="Close AI rail" className="flex size-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-foreground">
        <HiOutlineXMark className="size-4" />
      </button>
    </div>
  );
}

function TabBar({ tab, onChange, highlightCount }) {
  return (
    <div role="tablist" className="flex shrink-0 border-b border-border px-2">
      {TABS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={tab === id}
          onClick={() => onChange(id)}
          className={cn(
            '-mb-px flex h-10 cursor-pointer items-center gap-1.5 border-0 border-b-2 bg-transparent px-2.5 text-[13px] transition-colors',
            tab === id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
          {id === 'highlights' && highlightCount > 0 && <span className="font-mono text-[10.5px] text-primary">{highlightCount}</span>}
        </button>
      ))}
    </div>
  );
}

// The closed rail: a narrow strip that keeps the way back in view.
function RailStrip({ onOpen }) {
  return (
    <div className="flex h-full w-11 shrink-0 flex-col items-center border-l border-border bg-[var(--bg-secondary)] pt-2">
      <button type="button" onClick={onOpen} title="Open AI rail (a)" aria-label="Open AI rail" className="flex size-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-primary hover:bg-[var(--bg-hover)]">
        <HiOutlineSparkles className="size-4" />
      </button>
    </div>
  );
}

// Each plugin tab's state, kept while other tabs are shown. PLUGIN_TABS is
// fixed when the bundle loads, so these hooks run in the same order every render.
function usePluginTabs(input) {
  return Object.fromEntries(PLUGIN_TABS.map((t) => [t.id, t.useTab(input)]));
}

// One AI run at a time: a tab may start one only while no other tab is running.
const busyTabs = (summary, pluginTabs) => [
  ...(summary.summarizing ? ['summary'] : []),
  ...PLUGIN_TABS.filter((t) => t.busy(pluginTabs[t.id])).map((t) => t.id),
];

function TabPanel({ tab, ctx }) {
  const { ai, article, summary, pluginTabs, chat, highlights, onHighlightDeleted, suggest, textReady } = ctx;
  const busy = busyTabs(summary, pluginTabs);
  const canRun = (id) => Boolean(ai.selectedModel) && textReady && busy.every((b) => b === id);
  const plugin = PLUGIN_TABS.find((t) => t.id === tab);
  if (plugin) return <plugin.Panel tab={pluginTabs[tab]} canRun={canRun(tab)} />;
  if (tab === 'chat') return <ChatTab chat={chat} onSuggest={suggest} />;
  if (tab === 'highlights') return <HighlightsTab highlights={highlights} onDelete={onHighlightDeleted} />;
  return <SummaryTab article={article} s={summary} canGenerate={canRun('summary')} />;
}

// What the rail shows under its header: nothing while models load, setup
// when there is no engine or Gemini Nano still has to be downloaded, else the tabs.
function railStage(ai) {
  if (!ai.checked) return 'checking';
  if (!ai.ready) return 'no-engine';
  return nanoNeedsDownload(ai.models.find((m) => m.name === ai.selectedModel)) ? 'nano-download' : 'tabs';
}

function SetupNotice({ stage, ai }) {
  if (stage === 'no-engine') return <div className="border-b border-border p-4"><NoAIEngine onReady={ai.loadModels} /></div>;
  if (stage !== 'nano-download') return null;
  const reloadModels = () => fetchAIModels().then(({ models }) => ai.loadModels(models)).catch(() => {});
  return <div className="border-b border-border p-4"><NanoDownloadNotice onDone={reloadModels} /></div>;
}

// Why the rail won't run, or only chats, on this article (articleTextStatus,
// context.js): a model given only the title writes what such an article
// usually says, so nothing is sent and the reader is told instead.
const NO_TEXT = {
  loading: 'Waiting for the article’s text to load…',
  missing: 'This article’s text didn’t load, so AI has nothing to summarize or answer from. It won’t guess from the title.',
  short: 'Only a short part of this article loaded: too little to summarize. You can still ask about what’s there.',
};

// What the rail may do with the article's text: everything when it's ready,
// chat only when it's short. It is loading from the moment the article opens,
// not only once the fetch has started, so nothing flashes "didn't load" first.
function railText(article, extractedContent, extraction) {
  const loading = Boolean(extraction.extracting) || extraction.settled === false;
  const textStatus = articleTextStatus(article, extractedContent, loading);
  return { textStatus, textReady: textStatus === 'ready', canChat: textStatus === 'ready' || textStatus === 'short' };
}

function NoTextNotice({ status, link, onRetry }) {
  if (status === 'ready') return null;
  return (
    <div role="status" className="flex flex-col gap-2 border-b border-border px-4 py-3 text-[13px] leading-relaxed text-muted-foreground">
      <p className="m-0 flex items-start gap-2"><HiOutlineDocumentText className="mt-0.5 size-4 shrink-0" /> {NO_TEXT[status]}</p>
      {status !== 'loading' && link && (
        <div className="flex flex-wrap items-center gap-0.5">
          {onRetry && <RailAction onClick={onRetry}><HiOutlineArrowPath /> Try loading it again</RailAction>}
          <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-primary hover:bg-[var(--bg-hover)] [&_svg]:size-3.5"><HiOutlineArrowTopRightOnSquare /> Read on the original site</a>
        </div>
      )}
    </div>
  );
}

/**
 * The AI rail beside the open article: Summary, plugins' tabs, Chat and
 * Highlights, the voice it answers in, and an "Ask AI" box on every tab.
 * Resizable from its left edge; closed, it leaves a thin strip. Tab state
 * lives in hooks here (not in the tabs) so it survives tab switches. Nothing
 * runs until the article's text has loaded, and a short text gets chat only
 * (NoTextNotice); `extraction` is useArticleExtraction(): its `extracting`,
 * `settled` and `retry` are used.
 */
export default function AIRail({ isOpen, onClose, width, onResize, article, extractedContent, extraction = {}, feedTitle, onSummarySaved, highlights = [], onHighlightDeleted }) {
  const [tab, setTab] = useState('summary');
  const askRef = useRef(null);
  const ai = useAIModels();
  const model = ai.selectedModel;
  const summary = useArticleSummary({ article, extractedContent, model, feedTitle, onSummarySaved });
  const pluginTabs = usePluginTabs({ article, extractedContent, model });
  const chat = useArticleChat({ article, extractedContent, model });

  if (!isOpen) return <RailStrip onOpen={onClose} />;
  const stage = railStage(ai);
  const { textStatus, textReady, canChat } = railText(article, extractedContent, extraction);
  const ask = () => { setTab('chat'); chat.send(); };
  const suggest = (text) => { chat.setInput(text); askRef.current?.focus(); };
  const ctx = { ai, article, summary, pluginTabs, chat, highlights, onHighlightDeleted, suggest, textReady };

  return (
    <aside className="ai-drawer flex h-full shrink-0 flex-col overflow-hidden border-l border-border bg-[var(--bg-secondary)]" aria-label="AI assistant" style={{ width: `${width}px` }}>
      <ResizableHandle overlay className="left-0" onResize={onResize} />
      <Header ai={ai} onClose={onClose} />
      <SetupNotice stage={stage} ai={ai} />
      {stage === 'tabs' && (
        <>
          <TabBar tab={tab} onChange={setTab} highlightCount={highlights.length} />
          <VoiceStrips />
          <NoTextNotice status={textStatus} link={article?.link} onRetry={extraction.retry} />
          <div className="min-h-0 flex-1 overflow-y-auto"><TabPanel tab={tab} ctx={ctx} /></div>
          <AskBar chat={chat} disabled={!model || !canChat} noText={Boolean(model) && !canChat} onAsk={ask} inputRef={askRef} />
        </>
      )}
    </aside>
  );
}
