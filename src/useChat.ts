import { useCallback, useEffect, useRef, useState } from 'react';
import { sendChatRequest } from './client';
import type { ChatHistoryItem, ChatMessage, ChatRole, HeadersInput } from './types';

const ERROR_MESSAGE = 'Sorry, something went wrong. Please try again.';

interface UseChatOptions {
    endpoint: string;
    headers?: HeadersInput;
    greeting?: string;
    maxHistoryMessages?: number;
}

let idCounter = 0;
const createMessage = (role: ChatRole, content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
    id: `msg-${Date.now().toString(36)}-${(idCounter++).toString(36)}`,
    role,
    content,
    ...extra,
});

const initialMessages = (greeting?: string) => (greeting ? [createMessage('assistant', greeting)] : []);

/** Chat state and API calls behind <ChatInterface>. */
export function useChat(options: UseChatOptions) {
    const optionsRef = useRef(options);
    optionsRef.current = options;

    const [messages, setMessagesState] = useState<ChatMessage[]>(() => initialMessages(options.greeting));
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const messagesRef = useRef(messages);
    const loadingRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);
    const mountedRef = useRef(true);

    const setMessages = useCallback((next: (prev: ChatMessage[]) => ChatMessage[]) => {
        setMessagesState((prev) => {
            const value = next(prev);
            messagesRef.current = value;
            return value;
        });
    }, []);

    // Cancel any in-flight request if the component unmounts
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            abortRef.current?.abort();
        };
    }, []);

    const send = useCallback(
        async (text?: string) => {
            const fromInput = text === undefined;
            const content = (fromInput ? input : text).trim();
            if (!content || loadingRef.current) return;
            const { endpoint, headers, maxHistoryMessages } = optionsRef.current;

            // History: everything before this message, minus failed and empty replies
            let history: ChatHistoryItem[] = messagesRef.current
                .filter((m) => !m.error && m.content)
                .map(({ role, content: c }) => ({ role, content: c }));
            if (maxHistoryMessages !== undefined) {
                history = maxHistoryMessages > 0 ? history.slice(-maxHistoryMessages) : [];
            }

            const userMessage = createMessage('user', content);
            let reply = createMessage('assistant', '', { pending: true });
            setMessages((prev) => [...prev, userMessage, reply]);
            if (fromInput) setInput('');
            loadingRef.current = true;
            setIsLoading(true);

            const updateReply = (update: (m: ChatMessage) => ChatMessage) => {
                reply = update(reply);
                const snapshot = reply;
                setMessages((prev) => prev.map((m) => (m.id === snapshot.id ? snapshot : m)));
            };

            const controller = new AbortController();
            abortRef.current = controller;
            try {
                await sendChatRequest(
                    endpoint,
                    headers,
                    content,
                    history,
                    (event) => {
                        const { content: piece, sources } = event;
                        if (!piece && !sources) return;
                        updateReply((m) => ({
                            ...m,
                            content: piece ? m.content + piece : m.content,
                            sources: sources ?? m.sources,
                        }));
                    },
                    controller.signal,
                );
                if (mountedRef.current) updateReply((m) => ({ ...m, pending: false }));
            } catch (err) {
                if (!mountedRef.current) return; // unmounted: nothing to update
                if (controller.signal.aborted) {
                    updateReply((m) => ({ ...m, pending: false, stopped: true }));
                    return;
                }
                console.error(err);
                updateReply((m) => ({ ...m, pending: false, error: true, content: m.content || ERROR_MESSAGE }));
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

    /** Stop the reply that is streaming; the text received so far is kept. */
    const stop = useCallback(() => abortRef.current?.abort(), []);

    /** Send the last user message again, replacing its failed reply. */
    const retry = useCallback(async () => {
        if (loadingRef.current) return;
        const list = messagesRef.current;
        let i = list.length - 1;
        while (i >= 0 && list[i].role !== 'user') i--;
        if (i < 0) return;
        const text = list[i].content;
        const trimmed = list.slice(0, i);
        messagesRef.current = trimmed; // so send() builds history from the trimmed list
        setMessages(() => trimmed);
        await send(text);
    }, [send, setMessages]);

    /** Clear the conversation (back to the greeting). */
    const reset = useCallback(() => {
        abortRef.current?.abort();
        setMessages(() => initialMessages(optionsRef.current.greeting));
    }, [setMessages]);

    return { messages, input, setInput, isLoading, send, stop, retry, reset };
}
