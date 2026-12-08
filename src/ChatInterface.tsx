import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Components } from 'react-markdown';
import { mergeRagConfig } from './defaults';
import { ChatMarkdown, SourceList, type PluggableList } from './markdown';
import type {
    ChatMessage,
    ChunkingConfig,
    CitationConfig,
    EmbeddingConfig,
    HistoryConfig,
    ModelConfig,
    RagConfig,
    RagPrompts,
    RetrievalConfig,
} from './types';
import { useRagChat, type UseRagChatOptions, type UseRagChatResult } from './useRagChat';

const MAX_TEXTAREA_HEIGHT = 200; // px: the input scrolls after this

export interface ChatTheme {
    /** Accent: send button, focus ring, starter prompt borders. */
    primary: string;
    primaryText: string;
    background: string;
    headerBackground: string;
    inputAreaBackground: string;
    inputBackground: string;
    text: string;
    mutedText: string;
    border: string;
    userBubble: string;
    userText: string;
    assistantBubble: string;
    assistantText: string;
    errorBubble: string;
    errorText: string;
    /** Background of an expanded source passage. */
    sourceBackground: string;
    radius: string;
    bubbleRadius: string;
    fontFamily: string;
    fontSize: string;
}

const themeVars: Record<keyof ChatTheme, string> = {
    primary: '--rcu-primary',
    primaryText: '--rcu-primary-text',
    background: '--rcu-bg',
    headerBackground: '--rcu-header-bg',
    inputAreaBackground: '--rcu-input-area-bg',
    inputBackground: '--rcu-input-bg',
    text: '--rcu-text',
    mutedText: '--rcu-muted',
    border: '--rcu-border',
    userBubble: '--rcu-user-bg',
    userText: '--rcu-user-text',
    assistantBubble: '--rcu-assistant-bg',
    assistantText: '--rcu-assistant-text',
    errorBubble: '--rcu-error-bg',
    errorText: '--rcu-error-text',
    sourceBackground: '--rcu-source-bg',
    radius: '--rcu-radius',
    bubbleRadius: '--rcu-bubble-radius',
    fontFamily: '--rcu-font',
    fontSize: '--rcu-font-size',
};

export interface ChatLabels {
    send: string;
    stop: string;
    clear: string;
    copy: string;
    copied: string;
    retry: string;
    thinking: string;
    typing: string;
    sources: string;
    stopped: string;
    inputAriaLabel: string;
}

const defaultLabels: ChatLabels = {
    send: 'Send',
    stop: 'Stop',
    clear: 'Clear',
    copy: 'Copy',
    copied: 'Copied',
    retry: 'Retry',
    thinking: 'Thinking…',
    typing: 'typing…',
    sources: 'Sources',
    stopped: 'Stopped',
    inputAriaLabel: 'Message',
};

export interface ChatInterfaceProps extends Omit<UseRagChatOptions, 'rag'> {
    // ----- Identity and text -----
    /** Assistant name, shown in the header and sent as `config.assistantName`. */
    name?: string;
    /** Header text; defaults to `name`. Kept for compatibility with the original component. */
    title?: string;
    /** Input placeholder. */
    placeholder?: string;

    // ----- RAG settings (all are merged into the `config` sent to the backend) -----
    /** What the assistant knows about, e.g. "Insurellm, an insurance technology company". */
    domain?: string;
    language?: string;
    /** System prompt for the answering model (`config.prompts.system`). */
    systemPrompt?: string;
    /** Standalone-question / condense prompt (`config.prompts.queryRewrite`). */
    queryRewritePrompt?: string;
    /** Final user-message template (`config.prompts.answerTemplate`), e.g. with {context} and {question}. */
    answerPromptTemplate?: string;
    /** Per-passage template (`config.prompts.contextTemplate`). */
    contextTemplate?: string;
    /** Reply for questions the documents can't answer (`config.prompts.noAnswer`). */
    noAnswerMessage?: string;
    /** Any other prompts, by name. */
    prompts?: RagPrompts;
    model?: ModelConfig;
    rewriteModel?: ModelConfig;
    embedding?: EmbeddingConfig;
    retrieval?: RetrievalConfig;
    chunking?: ChunkingConfig;
    historyConfig?: HistoryConfig;
    citations?: CitationConfig;
    /** Anything else your backend needs. */
    metadata?: Record<string, unknown>;
    /** A full RAG config. The individual props above override its fields. */
    rag?: RagConfig;

    // ----- UI -----
    /** Clickable example questions, shown until the user sends a message. */
    starterPrompts?: string[];
    /** Show [n] citation markers and the sources list under replies. Default true. */
    showSources?: boolean;
    /** "cited": only sources the reply cites (default). "all": every source returned. */
    sourcesDisplay?: 'cited' | 'all';
    showHeader?: boolean;
    showCopyButton?: boolean;
    showClearButton?: boolean;
    showStopButton?: boolean;
    showRetryButton?: boolean;
    /** Extra content in the header, right side (e.g. a logo or menu). */
    headerActions?: ReactNode;
    /** Shown under the input, e.g. a disclaimer. */
    footer?: ReactNode;
    /** Replace the content of a message bubble. Return undefined to use the default. */
    renderMessage?: (message: ChatMessage, chat: UseRagChatResult) => ReactNode | undefined;
    /** Extra content under each assistant reply (e.g. feedback buttons). */
    renderMessageActions?: (message: ChatMessage, chat: UseRagChatResult) => ReactNode;
    /** Override markdown elements. */
    markdownComponents?: Components;
    /** Extra remark plugins (e.g. remark-math). */
    remarkPlugins?: PluggableList;
    labels?: Partial<ChatLabels>;
    theme?: Partial<ChatTheme>;
    /** "light" (default), "dark", or "auto" to follow the OS setting. */
    colorScheme?: 'light' | 'dark' | 'auto';
    /** Longest message the user can type. */
    maxInputLength?: number;
    autoFocus?: boolean;
    disabled?: boolean;
    /** Extra classes for the outer container (e.g. sizing or margins). */
    className?: string;
    style?: CSSProperties;
    /** Receives the chat state and actions, for controlling the chat from outside. */
    chatRef?: (chat: UseRagChatResult) => void;
}

function CopyButton({ text, labels }: { text: string; labels: ChatLabels }) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const t = setTimeout(() => setCopied(false), 1500);
        return () => clearTimeout(t);
    }, [copied]);
    return (
        <button
            type="button"
            className="rcu-action"
            onClick={() => {
                void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined);
            }}
        >
            {copied ? labels.copied : labels.copy}
        </button>
    );
}

export function ChatInterface(props: ChatInterfaceProps) {
    const {
        name = 'Assistant',
        title,
        placeholder = 'Type your message...',
        greeting = 'Hello! How can I assist you today?',
        domain,
        language,
        systemPrompt,
        queryRewritePrompt,
        answerPromptTemplate,
        contextTemplate,
        noAnswerMessage,
        prompts,
        model,
        rewriteModel,
        embedding,
        retrieval,
        chunking,
        historyConfig,
        citations,
        metadata,
        rag,
        starterPrompts,
        showSources = true,
        sourcesDisplay = 'cited',
        showHeader = true,
        showCopyButton = true,
        showClearButton = true,
        showStopButton = true,
        showRetryButton = true,
        headerActions,
        footer,
        renderMessage,
        renderMessageActions,
        markdownComponents,
        remarkPlugins,
        labels: labelOverrides,
        theme,
        colorScheme = 'light',
        maxInputLength,
        autoFocus,
        disabled,
        className = '',
        style,
        chatRef,
        ...chatOptions
    } = props;

    const labels = { ...defaultLabels, ...labelOverrides };

    const ragConfig = mergeRagConfig(rag, {
        assistantName: props.name, // only when set, so the default body stays { message, history }
        domain,
        language,
        prompts: {
            ...prompts,
            system: systemPrompt ?? prompts?.system,
            queryRewrite: queryRewritePrompt ?? prompts?.queryRewrite,
            answerTemplate: answerPromptTemplate ?? prompts?.answerTemplate,
            contextTemplate: contextTemplate ?? prompts?.contextTemplate,
            noAnswer: noAnswerMessage ?? prompts?.noAnswer,
        },
        model,
        rewriteModel,
        embedding,
        retrieval,
        chunking,
        history: historyConfig,
        citations,
        metadata,
    });

    const chat = useRagChat({ ...chatOptions, greeting, rag: ragConfig });
    const { messages, input, setInput, isLoading, send, stop, retry, reset } = chat;
    useEffect(() => {
        chatRef?.(chat);
    });

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    // Follow new messages only while the user is at the bottom, so scrolling up to read isn't interrupted
    const stickToBottom = useRef(true);
    const lastScrollTop = useRef(0);
    const messageCount = useRef(messages.length);

    const handleScroll = () => {
        const el = scrollRef.current;
        if (!el) return;
        const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        if (atBottom) stickToBottom.current = true;
        // Only an upward scroll by the user stops following; a smooth scroll still on its way down must not.
        else if (el.scrollTop < lastScrollTop.current) stickToBottom.current = false;
        lastScrollTop.current = el.scrollTop;
    };

    useEffect(() => {
        const el = scrollRef.current;
        const isNewMessage = messages.length !== messageCount.current;
        messageCount.current = messages.length;
        if (!el || !stickToBottom.current) return;
        // Glide to a new message; follow streamed text instantly so the view doesn't lag behind it.
        const reduceMotion =
            typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (typeof el.scrollTo === 'function') {
            el.scrollTo({ top: el.scrollHeight, behavior: isNewMessage && !reduceMotion ? 'smooth' : 'auto' });
        } else {
            el.scrollTop = el.scrollHeight;
        }
    }, [messages]);

    const resizeTextarea = () => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
        el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden';
    };

    const submit = (text?: string) => {
        if (disabled) return;
        stickToBottom.current = true; // always jump to the newest message when sending
        void send(text);
        requestAnimationFrame(resizeTextarea);
    };

    const themeStyle: Record<string, string> = {};
    if (theme) {
        for (const [key, value] of Object.entries(theme)) {
            if (value !== undefined) themeStyle[themeVars[key as keyof ChatTheme]] = value;
        }
    }

    const hasUserMessage = messages.some((m) => m.role === 'user');
    const lastMessage = messages[messages.length - 1];

    const bubbleClass = (m: ChatMessage) =>
        `rcu-bubble ${m.role === 'user' ? 'rcu-bubble-user' : m.error ? 'rcu-bubble-error' : 'rcu-bubble-assistant'}`;

    const bubbleContent = (m: ChatMessage) => {
        const custom = renderMessage?.(m, chat);
        if (custom !== undefined) return custom;
        if (!m.content) {
            if (m.pending) return <span className="rcu-pulse">{labels.thinking}</span>;
            if (m.stopped) return <span className="rcu-muted-inline">{labels.stopped}</span>;
            return null;
        }
        if (m.role === 'user') return <div className="rcu-plain">{m.content}</div>;
        return (
            <ChatMarkdown
                text={m.content}
                citations={showSources}
                components={markdownComponents}
                remarkPlugins={remarkPlugins}
            />
        );
    };

    return (
        <div
            className={`rcu-root ${className}`}
            data-color-scheme={colorScheme}
            style={{ ...themeStyle, ...style } as CSSProperties}
        >
            {showHeader && (
                <div className="rcu-header">
                    <span className="rcu-title">{title ?? name}</span>
                    <div className="rcu-header-right">
                        {isLoading && <span className="rcu-typing">{labels.typing}</span>}
                        {headerActions}
                        {showClearButton && hasUserMessage && (
                            <button type="button" className="rcu-header-button" onClick={reset}>
                                {labels.clear}
                            </button>
                        )}
                    </div>
                </div>
            )}

            <div ref={scrollRef} onScroll={handleScroll} className="rcu-messages" role="log" aria-live="polite">
                {messages.map((m) => (
                    <div key={m.id} className={`rcu-row rcu-row-${m.role}`}>
                        <div className={bubbleClass(m)}>
                            {bubbleContent(m)}
                            {showSources && m.role === 'assistant' && m.sources && (
                                <SourceList
                                    text={m.content}
                                    sources={m.sources}
                                    display={sourcesDisplay}
                                    label={labels.sources}
                                    components={markdownComponents}
                                />
                            )}
                        </div>
                        {m.role === 'assistant' && !m.pending && !m.metadata?.greeting && (
                            <div className="rcu-actions">
                                {showCopyButton && m.content && !m.error && (
                                    <CopyButton text={m.content} labels={labels} />
                                )}
                                {showRetryButton && m.error && m.id === lastMessage?.id && !isLoading && (
                                    <button type="button" className="rcu-action" onClick={() => void retry()}>
                                        {labels.retry}
                                    </button>
                                )}
                                {renderMessageActions?.(m, chat)}
                            </div>
                        )}
                    </div>
                ))}

                {starterPrompts && starterPrompts.length > 0 && !hasUserMessage && !isLoading && (
                    <div className="rcu-starters">
                        {starterPrompts.map((p) => (
                            <button
                                key={p}
                                type="button"
                                className="rcu-starter"
                                disabled={disabled}
                                onClick={() => submit(p)}
                            >
                                {p}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <form
                className="rcu-form"
                onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                }}
            >
                <textarea
                    ref={textareaRef}
                    className="rcu-input"
                    rows={1}
                    aria-label={labels.inputAriaLabel}
                    placeholder={placeholder}
                    value={input}
                    maxLength={maxInputLength}
                    autoFocus={autoFocus}
                    disabled={disabled}
                    onChange={(e) => {
                        setInput(e.target.value);
                        resizeTextarea();
                    }}
                    onKeyDown={(e) => {
                        // Enter sends, Shift+Enter adds a new line, Enter during IME composition does nothing
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            submit();
                        }
                    }}
                />
                {isLoading && showStopButton ? (
                    <button type="button" className="rcu-send rcu-stop" onClick={stop}>
                        {labels.stop}
                    </button>
                ) : (
                    <button
                        type="submit"
                        className="rcu-send"
                        disabled={disabled || isLoading || input.trim() === ''}
                    >
                        {labels.send}
                    </button>
                )}
            </form>
            {footer && <div className="rcu-footer">{footer}</div>}
        </div>
    );
}

export default ChatInterface;
