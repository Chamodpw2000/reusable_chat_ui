import { useCallback, useEffect, useRef, useState } from 'react';
import { sendChatRequest } from './client';
import { defaultBuildRequestBody } from './defaults';
import type {
    BuildRequestBody,
    ChatHistoryItem,
    ChatMessage,
    ChatRole,
    ChatTransportOptions,
    RagConfig,
    StreamEvent,
} from './types';

export const DEFAULT_ERROR_MESSAGE = 'Sorry, something went wrong. Please try again.';

export interface UseRagChatOptions extends ChatTransportOptions {
    /** First assistant message, shown before the user types. Pass "" or omit for none. */
    greeting?: string;
    /** Messages to start with (e.g. a restored conversation). Overrides `greeting`. */
    initialMessages?: ChatMessage[];
    /** RAG settings sent to the backend as `config`. */
    rag?: RagConfig;
    /** Sent as `sessionId` when set, for backends that keep server-side state. */
    sessionId?: string;
    /** Shape of the request body. Default: { message, history, sessionId?, config? }. */
    buildRequestBody?: BuildRequestBody;
    /** Send at most this many history messages (most recent). Default: all. */
    maxHistoryMessages?: number;
    /** Include the greeting in the history sent to the backend. Default true (as the original chatbot does). */
    includeGreetingInHistory?: boolean;
    /** Text shown in a failed reply bubble when no text was received. */
    errorMessage?: string;

    onSend?: (message: ChatMessage) => void;
    /** Called when a reply has finished streaming. */
    onResponse?: (message: ChatMessage) => void;
    /** Called for every parsed stream event. */
    onStreamEvent?: (event: StreamEvent) => void;
    /** Called with any request/stream error, after the reply is marked as failed. */
    onError?: (error: unknown) => void;
    /** Called whenever the message list changes (e.g. to persist it). */
    onMessagesChange?: (messages: ChatMessage[]) => void;
}

export interface UseRagChatResult {
    messages: ChatMessage[];
    input: string;
    setInput: (value: string) => void;
    isLoading: boolean;
    /** The last error, cleared on the next send. */
    error: unknown;
    /** Send `text`, or the current input when omitted. */
    send: (text?: string) => Promise<void>;
    /** Stop the reply that is streaming; the text received so far is kept. */
    stop: () => void;
    /** Send the last user message again, replacing its reply. */
    retry: () => Promise<void>;
    /** Clear the conversation (back to the greeting). */
    reset: () => void;
    setMessages: (messages: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => void;
}

let idCounter = 0;
const newId = () =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `msg-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

export const createMessage = (role: ChatRole, content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
    id: newId(),
    role,
    content,
    createdAt: Date.now(),
    ...extra,
});

const GREETING_FLAG = 'greeting';

const initialMessagesFor = (o: UseRagChatOptions): ChatMessage[] =>
    o.initialMessages ?? (o.greeting ? [createMessage('assistant', o.greeting, { metadata: { [GREETING_FLAG]: true } })] : []);

/** Headless chat state and API calls. Use it to build a custom UI, or use <ChatInterface>. */
export function useRagChat(options: UseRagChatOptions): UseRagChatResult {
    const optionsRef = useRef(options);
    optionsRef.current = options;

    const [messages, setMessagesState] = useState<ChatMessage[]>(() => initialMessagesFor(options));
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<unknown>(null);

    const messagesRef = useRef(messages);
    const loadingRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);
    const mountedRef = useRef(true);

    const setMessages = useCallback<UseRagChatResult['setMessages']>((next) => {
        setMessagesState((prev) => {
            const value = typeof next === 'function' ? next(prev) : next;
            messagesRef.current = value;
            return value;
        });
    }, []);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            abortRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        optionsRef.current.onMessagesChange?.(messages);
    }, [messages]);

    const send = useCallback(
        async (text?: string) => {
            const fromInput = text === undefined;
            const content = (fromInput ? input : text).trim();
            if (!content || loadingRef.current) return;
            const o = optionsRef.current;

            // History: everything before this message, minus failed and empty replies
            let history: ChatHistoryItem[] = messagesRef.current
                .filter((m) => !m.error && m.content)
                .filter((m) => o.includeGreetingInHistory !== false || !m.metadata?.[GREETING_FLAG])
                .map(({ role, content: c }) => ({ role, content: c }));
            if (o.maxHistoryMessages !== undefined) {
                history = o.maxHistoryMessages > 0 ? history.slice(-o.maxHistoryMessages) : [];
            }

            const userMessage = createMessage('user', content);
            let reply = createMessage('assistant', '', { pending: true });
            setMessages((prev) => [...prev, userMessage, reply]);
            if (fromInput) setInput('');
            loadingRef.current = true;
            setIsLoading(true);
            setError(null);
            o.onSend?.(userMessage);

            const updateReply = (update: (m: ChatMessage) => ChatMessage) => {
                reply = update(reply);
                const snapshot = reply;
                setMessages((prev) => prev.map((m) => (m.id === snapshot.id ? snapshot : m)));
            };

            const controller = new AbortController();
            abortRef.current = controller;
            try {
                const build = o.buildRequestBody ?? defaultBuildRequestBody;
                const body = build(content, history, { config: o.rag, sessionId: o.sessionId });
                await sendChatRequest(
                    body,
                    o,
                    (event) => {
                        optionsRef.current.onStreamEvent?.(event);
                        if (event.content === undefined && !event.sources && !event.metadata) return;
                        updateReply((m) => ({
                            ...m,
                            content: event.content ? m.content + event.content : m.content,
                            sources: event.sources ?? m.sources,
                            metadata: event.metadata ? { ...m.metadata, ...event.metadata } : m.metadata,
                        }));
                    },
                    controller.signal,
                );
                if (!mountedRef.current) return;
                updateReply((m) => ({ ...m, pending: false }));
                optionsRef.current.onResponse?.(reply);
            } catch (err) {
                if (!mountedRef.current) return; // unmounted: nothing to update
                if (controller.signal.aborted) {
                    updateReply((m) => ({ ...m, pending: false, stopped: true }));
                    return;
                }
                const opts = optionsRef.current;
                updateReply((m) => ({
                    ...m,
                    pending: false,
                    error: true,
                    content: m.content || opts.errorMessage || DEFAULT_ERROR_MESSAGE,
                }));
                setError(err);
                if (opts.onError) opts.onError(err);
                else console.error(err);
            } finally {
                if (abortRef.current === controller) abortRef.current = null;
                if (mountedRef.current) {
                    loadingRef.current = false;
                    setIsLoading(false);
                }
            }
        },
        [input, setMessages],
    );

    const stop = useCallback(() => abortRef.current?.abort(), []);

    const retry = useCallback(async () => {
        if (loadingRef.current) return;
        const list = messagesRef.current;
        let i = list.length - 1;
        while (i >= 0 && list[i].role !== 'user') i--;
        if (i < 0) return;
        const text = list[i].content;
        const trimmed = list.slice(0, i);
        messagesRef.current = trimmed; // so send() builds history from the trimmed list
        setMessages(trimmed);
        await send(text);
    }, [send, setMessages]);

    const reset = useCallback(() => {
        abortRef.current?.abort();
        setMessages(initialMessagesFor({ ...optionsRef.current, initialMessages: undefined }));
        setError(null);
    }, [setMessages]);

    return { messages, input, setInput, isLoading, error, send, stop, retry, reset, setMessages };
}
