// ---------- Messages and wire format ----------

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
    /** Optional link to the original document; the title becomes a link when set. */
    url?: string;
    score?: number | null;
    /** The passage text, shown when the source is expanded. */
    snippet?: string;
    [key: string]: unknown;
}

/** One parsed server-sent event from a streaming backend. */
export interface StreamEvent {
    /** Text to append to the reply. */
    content?: string;
    /** Passages behind the reply (usually sent once, after the text). */
    sources?: ChatSource[];
    /** Error reported by the server mid-stream. */
    error?: string;
    /** The reply is complete. */
    done?: boolean;
    /** Any extra data (usage, ids, rewritten query...). Merged into the message's metadata. */
    metadata?: Record<string, unknown>;
}

/** A message as held in the chat UI. */
export interface ChatMessage {
    id: string;
    role: ChatRole;
    content: string;
    createdAt: number;
    /** The request for this reply failed. Failed replies are not sent back as history. */
    error?: boolean;
    /** The reply is still streaming. */
    pending?: boolean;
    /** The user stopped the reply before it finished. */
    stopped?: boolean;
    sources?: ChatSource[];
    metadata?: Record<string, unknown>;
}

// ---------- RAG configuration (sent to the backend as `config`) ----------

/**
 * Prompts for the RAG pipeline. All are plain strings; the backend decides how to use them.
 * Suggested placeholders the backend can fill in: {assistant_name}, {domain}, {context},
 * {question}, {conversation}, {language}.
 */
export interface RagPrompts {
    /** System prompt for the answering model. */
    system?: string;
    /** Turns a follow-up message into a standalone search query ("condense question" prompt). */
    queryRewrite?: string;
    /** Template for the final user message, e.g. "Context:\n{context}\n\nQuestion: {question}". */
    answerTemplate?: string;
    /** Format of one retrieved passage inside {context}, e.g. "[{n}]\n{content}". */
    contextTemplate?: string;
    /** Reply to use when the documents don't contain the answer. */
    noAnswer?: string;
    /** Any other named prompt your pipeline uses (routing, guardrails, summarising...). */
    [name: string]: string | undefined;
}

/** The language model that writes the answer (or rewrites the query). */
export interface ModelConfig {
    /** e.g. "openai", "anthropic", "bedrock", "azure-openai", "ollama". */
    provider?: string;
    /** e.g. "gpt-4.1-mini", "claude-sonnet-5-5". */
    name?: string;
    temperature?: number;
    maxTokens?: number;
    topP?: number;
    stop?: string[];
    [key: string]: unknown;
}

export interface EmbeddingConfig {
    provider?: string;
    /** e.g. "text-embedding-3-small". */
    model?: string;
    dimensions?: number;
    [key: string]: unknown;
}

export interface RerankConfig {
    enabled?: boolean;
    provider?: string;
    model?: string;
    /** How many passages to keep after reranking. */
    topN?: number;
    [key: string]: unknown;
}

export interface RetrievalConfig {
    /** Which knowledge base to search: index, collection, table, namespace... */
    knowledgeBase?: string;
    namespace?: string;
    searchType?: 'vector' | 'keyword' | 'hybrid' | (string & {});
    /** Passages given to the answering model. */
    topK?: number;
    /** Candidates from vector search. */
    vectorK?: number;
    /** Candidates from keyword search. */
    keywordK?: number;
    /** Constant for reciprocal rank fusion in hybrid search. */
    rrfK?: number;
    /** Most passages to take from one document. */
    maxPerDocument?: number;
    /** Drop passages scoring below this. */
    scoreThreshold?: number;
    /** Metadata filters, e.g. { doc_type: "contract" }. */
    filters?: Record<string, unknown>;
    rerank?: RerankConfig;
    [key: string]: unknown;
}

/** Ingestion-time settings, for backends that index on the fly or validate against them. */
export interface ChunkingConfig {
    strategy?: 'tokens' | 'headings' | 'sentences' | (string & {});
    maxTokens?: number;
    overlapTokens?: number;
    minTokens?: number;
    [key: string]: unknown;
}

export interface HistoryConfig {
    /** Last N history messages the backend should use. */
    maxMessages?: number;
    /** Cut each history message to this many characters. */
    maxCharsPerMessage?: number;
    /** Rewrite follow-up questions into standalone queries before retrieval. */
    rewriteQuery?: boolean;
}

export interface CitationConfig {
    /** Ask the model to cite passages like [1]. */
    enabled?: boolean;
    /** Return sources with the answer. */
    returnSources?: boolean;
    /** Characters of each passage to return as `snippet`. */
    snippetChars?: number;
}

/** Everything a backend needs to run a RAG pipeline for any domain and any model. */
export interface RagConfig {
    assistantName?: string;
    /** What the assistant knows about, e.g. "Insurellm, an insurance technology company". */
    domain?: string;
    /** Reply language, e.g. "en" or "Sinhala". */
    language?: string;
    prompts?: RagPrompts;
    model?: ModelConfig;
    /** Model for query rewriting, if different from `model`. */
    rewriteModel?: ModelConfig;
    embedding?: EmbeddingConfig;
    retrieval?: RetrievalConfig;
    chunking?: ChunkingConfig;
    history?: HistoryConfig;
    citations?: CitationConfig;
    /** Anything else your backend needs (tenant, user id, feature flags...). */
    metadata?: Record<string, unknown>;
    [key: string]: unknown;
}

// ---------- Transport ----------

export type HeadersInput =
    | Record<string, string>
    | (() => Record<string, string> | Promise<Record<string, string>>);

export interface BuildRequestBodyContext {
    /** The merged RAG config, or undefined when none was given. */
    config?: RagConfig;
    sessionId?: string;
}

export type BuildRequestBody = (
    message: string,
    history: ChatHistoryItem[],
    context: BuildRequestBodyContext,
) => unknown;

/** "json" mode: turn the response body into the reply text, or into an event with text and sources. */
export type ParseResponse = (data: unknown) => string | StreamEvent;

/** "stream" mode: turn one SSE `data:` payload into an event. Return null to skip it. */
export type ParseStreamEvent = (data: string) => StreamEvent | null | undefined;

export interface ChatTransportOptions {
    /** URL of the chat endpoint, e.g. "/api/chat" or "http://localhost:8000/chat/stream". */
    endpoint: string;
    /** "stream": reply arrives as server-sent events. "json": one JSON response. Default "stream". */
    mode?: 'stream' | 'json';
    /** HTTP method. Default "POST". */
    method?: string;
    /** Extra request headers, or a function returning them (e.g. to fetch a fresh token). */
    headers?: HeadersInput;
    credentials?: RequestCredentials;
    /** Custom fetch (for auth wrappers, tests, polyfills). Default: global fetch. */
    fetcher?: typeof fetch;
    parseResponse?: ParseResponse;
    parseStreamEvent?: ParseStreamEvent;
    /** Treat a stream that closes without a done event as an error. Default true. */
    requireDoneEvent?: boolean;
}
