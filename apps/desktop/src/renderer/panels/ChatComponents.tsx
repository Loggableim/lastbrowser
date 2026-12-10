/**
 * Chat UI components for Lastbrowser.
 *
 * Extracted from App.tsx to reduce the monolith. Contains three focused
 * components:
 *
 *   • ChatTranscript    - scrollable message list with empty/loading states
 *   • ChatMessageBody   - single message content renderer (text/HTML/research/JSON)
 *   • ChatComposer      - input form with mode toggle, model picker, slash commands
 *
 * All components are pure in the sense that they receive their state as props
 * and communicate back via callbacks — no Zustand or context dependencies.
 */

import React, {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import {
  Columns3,
  Cpu,
  Layers,
  Loader2,
  Plus,
  Send,
  Sparkles,
  StopCircle,
  UserCircle
} from 'lucide-react';
import { brandAssets } from '../brand.js';
import { pastedPngImages, type ChatImage } from '../chat-image-paste.js';
import { describeChatContent } from '../chat-display.js';
import { RichTextRenderer } from '../NativeRichText.js';
import { AdvancedWebUiTools } from './AdvancedWebUiTools.js';
import type { DesktopChatMessage, DesktopSessionDetail, ChatRunState } from '../shell-state.js';
import { shouldShowNativeTurnUsage, type NativeChatTurnUsage } from '../chat-usage.js';
import { useDesktopI18n } from '../i18n.js';
import { qualifyModelForProvider } from '../provider-model-selection.js';
import { ReasoningEffortPicker } from '../components/ReasoningEffortPicker.js';
import { toBionicSegments } from '../utils/bionic-reading.js';
import { usePanelStore } from '../stores/usePanelStore.js';

// ─── Types ───────────────────────────────────────────────────────────────────

type ServiceStatus = Awaited<ReturnType<typeof window.lastbrowser.services.status>>;
type ComposerMode = 'action' | 'plan';

// ─── ChatTranscript ──────────────────────────────────────────────────────────

export type ChatTranscriptProps = {
  activeSession: DesktopSessionDetail | null;
  error: string;
  developerMessages: DesktopChatMessage[];
  loading: boolean;
  messages: DesktopChatMessage[];
  pendingUserMessage: string;
  ready: boolean;
  showDeveloperTools: boolean;
  showTokenUsage: boolean;
  showTps: boolean;
  showThinking: boolean;
  simplifiedToolCalling: boolean;
  latestTurnUsage: NativeChatTurnUsage | null;
  onCreateSession: () => void;
  serviceStatus: ServiceStatus | null;
};

export function ChatTranscript({
  activeSession,
  error,
  developerMessages,
  loading,
  messages,
  pendingUserMessage,
  ready,
  showDeveloperTools,
  showTokenUsage,
  showTps,
  showThinking,
  simplifiedToolCalling,
  latestTurnUsage,
  onCreateSession,
  serviceStatus
}: ChatTranscriptProps): React.JSX.Element {
  const { locale, t } = useDesktopI18n();
  const numberFormat = new Intl.NumberFormat(locale);
  const normalizedPendingUserMessage = pendingUserMessage.replace(/\s+/g, ' ').trim();
  let lastUserMessageIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'user') {
      lastUserMessageIndex = index;
      break;
    }
  }
  const pendingUserMessageAlreadyInTranscript = Boolean(normalizedPendingUserMessage)
    && lastUserMessageIndex >= 0
    && String(messages[lastUserMessageIndex].content || '').replace(/\s+/g, ' ').trim() === normalizedPendingUserMessage
    && messages.slice(lastUserMessageIndex + 1).some((message) =>
      message.role === 'assistant' && (message.pending || message.streaming));
  if (loading) {
    return (
      <div className="chat-transcript chat-state">
        <Loader2 size={22} className="spin" />
        <span>Loading session...</span>
      </div>
    );
  }

  if (!activeSession && !messages.length) {
    return (
      <div className="chat-transcript chat-empty-state">
        <img src={brandAssets.sidekickAvatar} alt="" />
        <h2>Start a Sidekick chat</h2>
        <p>Chat, browser actions, planning and workspace runs now use native Lastbrowser UI.</p>
        <button type="button" className="primary-action compact" onClick={onCreateSession} disabled={!ready}>
          <Plus size={15} />
          <span>New chat</span>
        </button>
      </div>
    );
  }

  return (
    <div className="chat-transcript">
      {error && <div className="chat-error">{error}</div>}
      {messages.map((message, index) => {
        const isLastAssistant = message.role === 'assistant' && !messages.slice(index + 1).some((item) => item.role === 'assistant');
        const messageUsage = isLastAssistant ? latestTurnUsage : null;
        const inputTokens = messageUsage?.inputTokens;
        const outputTokens = messageUsage?.outputTokens;
        const tokensPerSecond = messageUsage?.tokensPerSecond ?? message._turnTps;
        const toolCalls = normalizeToolCalls(message.tool_calls);
        const reasoning = typeof message.reasoning === 'string' ? message.reasoning.trim() : '';
        const hasActivity = toolCalls.length > 0 || (showThinking && reasoning.length > 0);

        return (
        <article key={`${message.role || 'message'}-${index}`} className={`chat-message ${message.role || 'assistant'} ${message.pending ? 'pending' : ''}`}>
          <div className="message-avatar">
            {message.role === 'user' ? <UserCircle size={17} /> : <img src={brandAssets.sidekickAvatar} alt="" />}
          </div>
          <div className="message-body">
            <div className="message-meta">
              <strong>{message.role === 'user' ? 'You' : message.role === 'system' ? 'System' : 'Sidekick'}</strong>
              {message.pending && <Loader2 size={13} className="spin" />}
            </div>
            <ChatMessageBody content={String(message.content || '')} />
            {message.role === 'user' && Array.isArray(message.attachments) && message.attachments.length > 0 && (
              <div className="chat-chip-row">
                {message.attachments.filter((name): name is string => typeof name === 'string' && name.trim().length > 0).map((name, index) => (
                  <span className="chat-attachment" key={`${name}-${index}`}>📎 {name}</span>
                ))}
              </div>
            )}
            {showThinking && reasoning && (
              <details className="chat-reasoning-details">
                <summary>{t('chat.reasoning')}</summary>
                <div className="chat-reasoning-content"><ChatMessageBody content={reasoning} /></div>
              </details>
            )}
            {hasActivity && (
              simplifiedToolCalling ? (
                <details className="chat-activity-details">
                  <summary>{t('settings.panels.notifications.compactActivity')} · {toolCalls.length}</summary>
                  {toolCalls.map((call, callIndex) => <ToolCallDetails key={call.id || `${call.name}-${callIndex}`} call={call} detailed={false} />)}
                </details>
              ) : (
                <section className="chat-tool-call-list">
                  {toolCalls.map((call, callIndex) => <ToolCallDetails key={call.id || `${call.name}-${callIndex}`} call={call} detailed />)}
                </section>
              )
            )}
            {shouldShowNativeTurnUsage({ isLatestAssistant: isLastAssistant, showTokenUsage, showTps, usage: messageUsage, persistedTps: message._turnTps }) && (
              <div className="chat-turn-usage" aria-label={t('chat.turnUsage')}>
                {showTokenUsage && inputTokens !== undefined && outputTokens !== undefined && (
                  <span>{t('chat.inputTokens', { count: numberFormat.format(inputTokens) })} · {t('chat.outputTokens', { count: numberFormat.format(outputTokens) })}</span>
                )}
                {showTps && typeof tokensPerSecond === 'number' && (
                  <span>{t('chat.tokensPerSecond', { count: numberFormat.format(tokensPerSecond) })}</span>
                )}
              </div>
            )}
          </div>
        </article>
        );
      })}
      {pendingUserMessage && !pendingUserMessageAlreadyInTranscript && (
        <article className="chat-message user pending">
          <div className="message-avatar"><UserCircle size={17} /></div>
          <div className="message-body">
            <div className="message-meta"><strong>You</strong><Loader2 size={13} className="spin" /></div>
            <ChatMessageBody content={pendingUserMessage} />
          </div>
        </article>
      )}
      {showDeveloperTools && (
        <section className="chat-developer-panel native-work-card">
          <div className="chat-developer-header">
            <div>
              <strong>Developer trace</strong>
              <span>{developerMessages.length} hidden messages</span>
            </div>
            <span>Hidden by default</span>
          </div>
          <div className="chat-developer-messages">
            {developerMessages.length ? developerMessages.map((message, index) => (
              <article key={`dev-${message.role || 'message'}-${index}`} className={`chat-developer-message ${message.role || 'assistant'}`}>
                <div className="message-meta">
                  <strong>{message.role || 'message'}</strong>
                </div>
                <pre>{String(message.content || '').trim() || '...'}</pre>
              </article>
            )) : (
              <div className="chat-developer-empty">No hidden prompts or tool messages.</div>
            )}
          </div>
          <AdvancedWebUiTools panel="chat" serviceStatus={serviceStatus} compact />
        </section>
      )}
    </div>
  );
}

type ToolCallView = { id?: string; name: string; arguments?: string };

function normalizeToolCalls(value: unknown): ToolCallView[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    const fn = record.function && typeof record.function === 'object' ? record.function as Record<string, unknown> : {};
    const name = String(fn.name || record.name || '').trim();
    if (!name) return [];
    const rawArgs = fn.arguments ?? record.arguments;
    let args = '';
    if (typeof rawArgs === 'string') args = rawArgs;
    else if (rawArgs && typeof rawArgs === 'object') {
      try { args = JSON.stringify(rawArgs, null, 2); } catch { args = ''; }
    }
    return [{ id: String(record.id || ''), name, arguments: args }];
  });
}

function ToolCallDetails({ call, detailed }: { call: ToolCallView; detailed: boolean }): React.JSX.Element {
  return (
    <details className={detailed ? 'chat-tool-call-details expanded' : 'chat-tool-call-details'}>
      <summary>{call.name}</summary>
      {call.arguments && <pre>{call.arguments}</pre>}
    </details>
  );
}

// ─── ChatMessageBody ─────────────────────────────────────────────────────────

export function ChatMessageBody({ content }: { content: string }): React.JSX.Element {
  const view = useMemo(() => describeChatContent(content), [content]);
  const bionicReading = usePanelStore((state) => state.visionImpaired.enabled && state.visionImpaired.bionicReading);

  switch (view.kind) {
    case 'empty':
      return <p>...</p>;
    case 'text':
      return bionicReading
        ? <BionicText text={view.text} />
        : <RichTextRenderer content={view.text} />;
    case 'html':
      return (
        <div className="chat-structured chat-html-structured">
          <div className="chat-structured-header">
            <strong>HTML response</strong>
            <span>{view.title || 'Markup payload'}</span>
          </div>
          <div className="chat-html-preview">
            <div className="chat-html-preview-chip">{view.title || 'HTML'}</div>
            <pre>{view.snippet}</pre>
          </div>
          <details className="chat-structured-raw">
            <summary>Show raw HTML</summary>
            <pre>{view.raw}</pre>
          </details>
        </div>
      );
    case 'research':
      return (
        <div className="chat-structured chat-research-structured">
          <div className="chat-structured-header">
            <strong>{bionicReading ? <BionicText text={view.summary} as="span" /> : view.summary}</strong>
            <span>{view.results.length} results</span>
          </div>
          {view.keyPoints.length > 0 && (
            <div className="chat-chip-row">
              {view.keyPoints.map((point, index) => <span key={`${point}-${index}`}>{bionicReading ? <BionicText text={point} as="span" /> : point}</span>)}
            </div>
          )}
          {view.results.length > 0 && (
            <div className="chat-result-list">
              {view.results.map((result, index) => (
                <article key={`${result.title}-${index}`} className="chat-result-card">
                  <div className="chat-result-card-head">
                    <strong>{bionicReading ? <BionicText text={result.title} as="span" /> : result.title}</strong>
                    {result.source && <span>{result.source}</span>}
                  </div>
                  {result.url && (
                    <a href={result.url} target="_blank" rel="noreferrer">
                      {result.url}
                    </a>
                  )}
                  {result.snippet && (bionicReading ? <BionicText text={result.snippet} /> : <p>{result.snippet}</p>)}
                </article>
              ))}
            </div>
          )}
          {view.nextSteps.length > 0 && (
            <div className="chat-next-steps">
              <strong>Next steps</strong>
              <ul>
                {view.nextSteps.map((step, index) => <li key={`${step}-${index}`}>{bionicReading ? <BionicText text={step} as="span" /> : step}</li>)}
              </ul>
            </div>
          )}
          <details className="chat-structured-raw">
            <summary>Show raw JSON</summary>
            <pre>{view.raw}</pre>
          </details>
        </div>
      );
    case 'json':
      return (
        <div className="chat-structured chat-json-structured">
          <div className="chat-structured-header">
            <strong>JSON response</strong>
            <span>{view.entries.length} fields</span>
          </div>
          <dl className="chat-json-grid">
            {view.entries.map((entry) => (
              <React.Fragment key={entry.key}>
                <dt>{entry.key}</dt>
                <dd>{bionicReading ? <BionicText text={entry.value || '-'} as="span" /> : entry.value || '-'}</dd>
              </React.Fragment>
            ))}
          </dl>
          <details className="chat-structured-raw">
            <summary>Show raw JSON</summary>
            <pre>{view.raw}</pre>
          </details>
        </div>
      );
    default:
      return <p>{content.trim()}</p>;
  }
}

/** Render app-owned chat text as React text nodes, never as generated HTML. */
export function BionicText({ text, enabled = true, as = 'p' }: { text: string; enabled?: boolean; as?: 'p' | 'span' }): React.JSX.Element {
  const Tag = as;
  if (!enabled) return <Tag>{text}</Tag>;
  return (
    <Tag>
      {toBionicSegments(text).map((segment, index) => segment.bold
        ? <strong key={index}>{segment.text}</strong>
        : <React.Fragment key={index}>{segment.text}</React.Fragment>)}
    </Tag>
  );
}

// ─── ChatComposer ─────────────────────────────────────────────────────────────

export type ChatComposerProps = {
  busy: boolean;
  mode: ComposerMode;
  model: string;
  /** Selectable models, grouped by provider. The current model remains visible when empty. */
  modelOptions: Array<{ id?: string; provider: string; providerId?: string; models: Array<{ id: string; label: string }> }>;
  modelProvider?: string;
  reasoningEffort: string;
  reasoningEfforts: string[];
  profile: string;
  ready: boolean;
  runState: ChatRunState;
  text: string;
  workspace: string;
  sessionId: string | null;
  onMode: (mode: ComposerMode) => void;
  onModelChange: (model: string) => void;
  onReasoningEffort: (effort: string) => void;
  onSend: (message: string, reasoningEffort?: string, images?: ChatImage[]) => Promise<boolean>;
  onStop: () => void;
  onText: (text: string) => void;
};

type SlashCmd = { name: string; help: string; action: string };

const SLASH_COMMANDS: SlashCmd[] = [
  { name: 'help', help: 'Show available commands', action: 'local' },
  { name: 'tabs', help: 'Synthesize open browser tabs (@tabs)', action: 'context' },
  { name: 'clear', help: 'Clear current conversation', action: 'local' },
  { name: 'new', help: 'Start a new conversation', action: 'local' },
  { name: 'compress', help: 'Compress conversation context', action: 'api' },
  { name: 'model', help: 'Switch model: /model <name>', action: 'api' },
  { name: 'workspace', help: 'Switch workspace: /workspace <path>', action: 'api' },
  { name: 'usage', help: 'Show token usage', action: 'api' },
  { name: 'gquota', help: 'Check Antigravity quota for connected Google accounts', action: 'api' },
  { name: 'theme', help: 'Toggle theme: /theme <name>', action: 'local' },
  { name: 'undo', help: 'Undo last exchange', action: 'local' },
];

/** Derive the last segment of a workspace path for display in the chip row. */
function workspaceLabel(path?: string | null): string {
  if (!path || path === 'default') return 'default';
  const raw = String(path || '');
  const normalized = raw.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/').filter(Boolean);
  return parts[parts.length - 1] || normalized;
}

export function ChatComposer({
  busy,
  mode,
  model,
  modelProvider,
  reasoningEffort,
  reasoningEfforts,
  modelOptions,
  profile,
  ready,
  runState,
  text,
  workspace,
  sessionId,
  onMode,
  onModelChange,
  onReasoningEffort,
  onSend,
  onStop,
  onText
}: ChatComposerProps): React.JSX.Element {
  const { t } = useDesktopI18n();
  const canSend = ready && text.trim().length > 0 && !busy;
  const running = runState === 'starting' || runState === 'streaming' || runState === 'cancelling';

  const [images, setImages] = useState<File[]>([]);
  const [imageError, setImageError] = useState('');
  const [preparingImages, setPreparingImages] = useState(false);
  const imageScope = JSON.stringify([profile, workspace, sessionId]);
  const imageScopeRef = useRef(imageScope);
  imageScopeRef.current = imageScope;
  useEffect(() => { setImages([]); setImageError(''); }, [imageScope]);
  const [showSlashDropdown, setShowSlashDropdown] = useState(false);
  const [slashFilter, setSlashFilter] = useState('');
  const slashRef = useRef<HTMLDivElement>(null);

  const filteredSlashCommands = useMemo(
    () => slashFilter ? SLASH_COMMANDS.filter((c) => c.name.startsWith(slashFilter)) : SLASH_COMMANDS,
    [slashFilter]
  );

  // Close slash dropdown on outside click
  useEffect(() => {
    if (!showSlashDropdown) return;
    function handleClick(e: MouseEvent) {
      if (slashRef.current && !slashRef.current.contains(e.target as Node)) setShowSlashDropdown(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [showSlashDropdown]);

  function executeSlashCommand(name: string): void {
    setShowSlashDropdown(false);
    if (images.length) { setImageError('Entferne Screenshots, bevor du einen Befehl verwendest.'); return; }
    const cmd = SLASH_COMMANDS.find((c) => c.name === name);
    if (!cmd) return;

    if (name === 'help') {
      const helpText = SLASH_COMMANDS.map((c) => `/${c.name} — ${c.help}`).join('\n');
      alert(`Available commands:\n\n${helpText}`);
      return;
    }
    if (name === 'clear') {
      if (confirm('Clear the current conversation?')) onText('');
      return;
    }
    if (name === 'new') {
      window.location.reload();
      return;
    }
    if (name === 'tabs') {
      onText(text ? `@tabs ${text}` : '@tabs ');
      return;
    }
    if (name === 'undo') {
      onText('/undo');
      void onSend('/undo');
      return;
    }
    // For API commands, send as message to agent
    onText('/' + name);
    void onSend('/' + name, reasoningEffort || undefined);
  }

  function handleComposerChange(value: string): void {
    onText(value);
    if (value.startsWith('/') && value.length > 1 && !value.includes(' ')) {
      setSlashFilter(value.slice(1).toLowerCase());
      setShowSlashDropdown(true);
    } else {
      setShowSlashDropdown(false);
    }
  }

  async function submit(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    if (!canSend || preparingImages) return;
    setShowSlashDropdown(false);
    setPreparingImages(true);
    setImageError('');
    const sendScope = imageScope;
    try {
      const payload = await Promise.all(images.map(async (file, index) => ({
        name: `screenshot-${Date.now()}-${index}.png`,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })));
      if (imageScopeRef.current !== sendScope) return;
      if (await onSend(text, reasoningEffort || undefined, payload) && imageScopeRef.current === sendScope) setImages([]);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : String(error));
    } finally { setPreparingImages(false); }
  }

  const isTabsActive = /@tabs\b/i.test(text);

  return (
    <form className="chat-composer" onSubmit={(event) => void submit(event)}>
      <div className="composer-toolbar">
        <div className="composer-mode" role="group" aria-label="Composer mode">
          <button type="button" className={mode === 'action' ? 'active' : ''} onClick={() => onMode('action')}>
            <Sparkles size={13} />
            <span>Action</span>
          </button>
          <button type="button" className={mode === 'plan' ? 'active' : ''} onClick={() => onMode('plan')}>
            <Columns3 size={13} />
            <span>Plan</span>
          </button>
        </div>
        <button
          type="button"
          className="composer-tab-btn"
          onClick={() => {
            if (isTabsActive) {
              onText(text.replace(/@tabs\s*/gi, '').trim());
            } else {
              onText(text ? `@tabs ${text}` : '@tabs ');
            }
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            border: 'none',
            background: isTabsActive ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.06)',
            color: isTabsActive ? '#38bdf8' : 'rgba(232, 242, 255, 0.65)',
            padding: '3px 8px',
            borderRadius: '6px',
            fontSize: '11px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
          title="Offene Browser-Tabs als Kontext einbinden (@tabs)"
        >
          <Layers size={13} />
          <span>@tabs</span>
        </button>
        <label className="composer-model" title="Model for this conversation">
            <Cpu size={13} />
            <select
              value={qualifyModelForProvider(model, modelProvider)}
              disabled={!ready || running}
              onChange={(event) => onModelChange(event.target.value)}
              style={{ backgroundColor: '#0b1325', color: '#e8f2ff' }}
            >
              {/* Keep the current model visible even when the catalog has not
                  loaded yet or the model is no longer offered. */}
              {!modelOptions.some((group) => group.models.some((m) => m.id === model && (!modelProvider || group.providerId === modelProvider))) && (
                <option value={qualifyModelForProvider(model, modelProvider)} style={{ backgroundColor: '#0b1325', color: '#e8f2ff' }}>
                  {model || 'default'}
                </option>
              )}
              {modelOptions.map((group) => (
                <optgroup key={group.id || group.providerId || group.provider} label={group.provider} style={{ backgroundColor: '#070c18', color: '#00d9ff', fontWeight: 700 }}>
                  {group.models.map((m) => (
                    <option key={`${group.id || group.providerId || group.provider}:${m.id}`} value={qualifyModelForProvider(m.id, group.providerId)} style={{ backgroundColor: '#0b1325', color: '#e8f2ff' }}>
                      {m.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
        </label>
        <ReasoningEffortPicker
          value={reasoningEffort}
          efforts={reasoningEfforts}
          disabled={!ready || running}
          onChange={onReasoningEffort}
        />
      </div>
      <div className="composer-input-row" ref={slashRef}>
        {showSlashDropdown && filteredSlashCommands.length > 0 && (
          <div className="slash-dropdown">
            {filteredSlashCommands.map((cmd) => (
              <button key={cmd.name} type="button" className="slash-dropdown-item" onClick={() => executeSlashCommand(cmd.name)}>
                <span className="slash-cmd-name">/{cmd.name}</span>
                <span className="slash-cmd-help">{cmd.help}</span>
                <span className="slash-cmd-badge">{cmd.action}</span>
              </button>
            ))}
          </div>
        )}
        <textarea
          value={text}
          placeholder={ready ? t('chat.composerPlaceholder') : t('chat.runtimeStarting')}
          rows={3}
          disabled={!ready}
          onChange={(event) => handleComposerChange(event.target.value)}
          onPaste={(event) => {
            if (preparingImages || busy || running) return;
            const pasted = pastedPngImages(Array.from(event.clipboardData.items));
            if (!pasted.length) return;
            setImages((current) => [...current, ...pasted].slice(0, 4));
            setImageError('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void submit();
            }
            if (event.key === 'Escape') setShowSlashDropdown(false);
          }}
        />
        {running ? (
          <button type="button" className="composer-send stop" onClick={onStop}>
            <StopCircle size={17} />
          </button>
        ) : (
          <button type="submit" className="composer-send" disabled={!canSend}>
            <Send size={17} />
          </button>
        )}
      </div>
      {images.length > 0 && <div className="composer-chips" aria-label="Screenshots">
        {images.map((image, index) => <span key={`${image.name}-${index}`}>
          Screenshot {index + 1} <button type="button" disabled={preparingImages} aria-label={`Screenshot ${index + 1} entfernen`} onClick={() => setImages((current) => current.filter((_, i) => i !== index))}>×</button>
        </span>)}
      </div>}
      {imageError && <div role="alert">{imageError}</div>}
      <div className="composer-chips">
        <span>{mode}</span>
        {isTabsActive && (
          <span style={{ color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.3)', background: 'rgba(56, 189, 248, 0.1)' }}>
            @tabs aktiv
          </span>
        )}
        <span>{model}</span>
        <span>{profile}</span>
        <span>{workspaceLabel(workspace)}</span>
      </div>
    </form>
  );
}
