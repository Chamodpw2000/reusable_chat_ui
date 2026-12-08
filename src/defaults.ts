import type {
    BuildRequestBody,
    ChatSource,
    ParseResponse,
    ParseStreamEvent,
    RagConfig,
    StreamEvent,
} from './types';

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

/** Copy of a value with undefined fields and empty objects removed. Returns undefined if nothing is left. */
export function compact<T>(value: T): T | undefined {
    if (!isPlainObject(value)) return value === undefined ? undefined : value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
        const c = compact(v);
        if (c !== undefined) out[k] = c;
    }
    return Object.keys(out).length ? (out as T) : undefined;
}

/** Deep-merge RAG configs. Later values win; plain objects merge, everything else is replaced. */
export function mergeRagConfig(...configs: (RagConfig | undefined)[]): RagConfig | undefined {
    const merge = (a: Record<string, unknown>, b: Record<string, unknown>) => {
        const out: Record<string, unknown> = { ...a };
        for (const [k, v] of Object.entries(b)) {
            if (v === undefined) continue;
            out[k] = isPlainObject(v) && isPlainObject(out[k]) ? merge(out[k] as Record<string, unknown>, v) : v;
        }
        return out;
    };
    let result: Record<string, unknown> = {};
    for (const c of configs) if (c) result = merge(result, c);
    return compact(result as RagConfig);
}

/**
 * Default body: { message, history }, the same as the original chatbot,
 * plus `sessionId` and `config` when they are set.
 */
export const defaultBuildRequestBody: BuildRequestBody = (message, history, { config, sessionId }) => {
    const body: Record<string, unknown> = { message, history };
    if (sessionId) body.sessionId = sessionId;
    const cfg = compact(config);
    if (cfg) body.config = cfg;
    return body;
};

/** Default JSON parser: { reply, sources? }. */
export const defaultParseResponse: ParseResponse = (data) => {
    const d = data as { reply?: unknown; sources?: unknown };
    if (typeof d?.reply !== 'string') throw new Error('Response has no "reply" field');
    const event: StreamEvent = { content: d.reply };
    if (Array.isArray(d.sources)) event.sources = d.sources as ChatSource[];
    return event;
};

/** Default SSE parser: `[DONE]` ends the reply, anything else is JSON { content?, sources?, error?, metadata? }. */
export const defaultParseStreamEvent: ParseStreamEvent = (data) => {
    if (data === '[DONE]') return { done: true };
    return JSON.parse(data) as StreamEvent;
};

/**
 * Parser for OpenAI-style chat completion streams
 * (`data: {"choices":[{"delta":{"content":"..."}}]}` ... `data: [DONE]`).
 */
export const openAIParseStreamEvent: ParseStreamEvent = (data) => {
    if (data === '[DONE]') return { done: true };
    const json = JSON.parse(data) as {
        choices?: { delta?: { content?: string | null } }[];
        error?: { message?: string } | string;
    };
    if (json.error) return { error: typeof json.error === 'string' ? json.error : json.error.message ?? 'Error' };
    return { content: json.choices?.[0]?.delta?.content ?? undefined };
};

/** Parser for backends that stream plain text tokens as `data:` lines. */
export const plainTextParseStreamEvent: ParseStreamEvent = (data) =>
    data === '[DONE]' ? { done: true } : { content: data };
