export type ChatRole = 'user' | 'assistant';

/** One turn sent to the backend as conversation history. */
export interface ChatHistoryItem {
    role: ChatRole;
    content: string;
}

/** A passage the answer was based on. Citations like [1] in the reply refer to `n`. */
export interface ChatSource {
    n: number;
    title?: string;
    heading?: string;
    doc_path?: string;
    score?: number | null;
    /** The passage text, shown when the source is expanded. */
    snippet?: string;
}

/** One server-sent event from the chat API. */
export interface StreamEvent {
    content?: string;
    sources?: ChatSource[];
    error?: string;
    done?: boolean;
}

/** A message as held in the chat UI. */
export interface ChatMessage {
    id: string;
    role: ChatRole;
    content: string;
    /** The request for this reply failed. Failed replies are not sent back as history. */
    error?: boolean;
    /** The reply is still streaming. */
    pending?: boolean;
    /** The user stopped the reply before it finished. */
    stopped?: boolean;
    sources?: ChatSource[];
}

/** Extra request headers, or a function returning them (e.g. to fetch a fresh token). */
export type HeadersInput =
    | Record<string, string>
    | (() => Record<string, string> | Promise<Record<string, string>>);
