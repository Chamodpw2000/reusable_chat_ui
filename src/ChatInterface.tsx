import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ChatMarkdown, SourceList } from './markdown';
import type { ChatMessage, HeadersInput } from './types';
import { useChat } from './useChat';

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

export interface ChatInterfaceProps {
    /** URL of the chat endpoint, e.g. "/api/chat". */
    endpoint: string;
    /** Extra request headers, or a function returning them (e.g. to fetch a fresh token). */
    headers?: HeadersInput;
    /** Send at most this many history messages (most recent). Default: all. The Lambda accepts up to 20. */
    maxHistoryMessages?: number;

    /** Assistant name, shown in the header. */
    name?: string;
    /** Input placeholder. */
    placeholder?: string;
    /** First assistant message, shown before the user types. Pass "" for none. */
    greeting?: string;
    /** Clickable example questions, shown until the user sends a message. */
    starterPrompts?: string[];
    /** Colours, radius and font. */
    theme?: Partial<ChatTheme>;
    /** Text of every button and status label, e.g. for translation. */
    labels?: Partial<ChatLabels>;
    /** Extra classes for the outer container (e.g. sizing or margins). */
    className?: string;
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

export function ChatInterface({
    endpoint,
    headers,
    maxHistoryMessages,
    name = 'Assistant',
    placeholder = 'Type your message...',
    greeting = 'Hello! How can I assist you today?',
    starterPrompts,
    theme,
    labels: labelOverrides,
    className = '',
}: ChatInterfaceProps) {
    const labels = { ...defaultLabels, ...labelOverrides };
    const { messages, input, setInput, isLoading, send, stop, retry, reset } = useChat({
        endpoint,
        headers,
        greeting,
        maxHistoryMessages,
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
        const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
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
        if (!m.content) {
            if (m.pending) return <span className="rcu-pulse">{labels.thinking}</span>;
            if (m.stopped) return <span className="rcu-muted-inline">{labels.stopped}</span>;
            return null;
        }
        if (m.role === 'user') return <div className="rcu-plain">{m.content}</div>;
        return <ChatMarkdown text={m.content} citations />;
    };

    return (
        <div className={`rcu-root ${className}`} style={themeStyle as CSSProperties}>
            <div className="rcu-header">
                <span className="rcu-title">{name}</span>
                <div className="rcu-header-right">
                    {isLoading && <span className="rcu-typing">{labels.typing}</span>}
                    {hasUserMessage && (
                        <button type="button" className="rcu-header-button" onClick={reset}>
                            {labels.clear}
                        </button>
                    )}
                </div>
            </div>

            <div ref={scrollRef} onScroll={handleScroll} className="rcu-messages" role="log" aria-live="polite">
                {messages.map((m, i) => (
                    <div key={m.id} className={`rcu-row rcu-row-${m.role}`}>
                        <div className={bubbleClass(m)}>
                            {bubbleContent(m)}
                            {m.role === 'assistant' && m.sources && (
                                <SourceList text={m.content} sources={m.sources} label={labels.sources} />
                            )}
                        </div>
                        {/* No actions under the greeting */}
                        {m.role === 'assistant' && !m.pending && !(i === 0 && greeting) && (
                            <div className="rcu-actions">
                                {m.content && !m.error && <CopyButton text={m.content} labels={labels} />}
                                {m.error && m.id === lastMessage?.id && !isLoading && (
                                    <button type="button" className="rcu-action" onClick={() => void retry()}>
                                        {labels.retry}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                ))}

                {starterPrompts && starterPrompts.length > 0 && !hasUserMessage && !isLoading && (
                    <div className="rcu-starters">
                        {starterPrompts.map((p) => (
                            <button key={p} type="button" className="rcu-starter" onClick={() => submit(p)}>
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
                {isLoading ? (
                    <button type="button" className="rcu-send rcu-stop" onClick={stop}>
                        {labels.stop}
                    </button>
                ) : (
                    <button type="submit" className="rcu-send" disabled={input.trim() === ''}>
                        {labels.send}
                    </button>
                )}
            </form>
        </div>
    );
}

export default ChatInterface;
