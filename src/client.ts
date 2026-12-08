import { defaultParseResponse, defaultParseStreamEvent } from './defaults';
import { readSSE } from './sse';
import type { ChatTransportOptions, StreamEvent } from './types';

/** A failed chat request. `status` is set for HTTP errors; `serverMessage` for errors the backend reported. */
export class ChatRequestError extends Error {
    status?: number;
    serverMessage?: string;
    constructor(message: string, init: { status?: number; serverMessage?: string } = {}) {
        super(message);
        this.name = 'ChatRequestError';
        this.status = init.status;
        this.serverMessage = init.serverMessage;
    }
}

async function errorFromResponse(res: Response): Promise<ChatRequestError> {
    let serverMessage: string | undefined;
    try {
        const text = await res.text();
        try {
            const json = JSON.parse(text) as { error?: unknown; detail?: unknown; message?: unknown };
            const msg = json.error ?? json.message ?? json.detail;
            serverMessage = typeof msg === 'string' ? msg : msg !== undefined ? JSON.stringify(msg) : text;
        } catch {
            serverMessage = text || undefined;
        }
    } catch {
        // body unreadable: keep the status only
    }
    return new ChatRequestError(`Request failed with status ${res.status}`, { status: res.status, serverMessage });
}

/**
 * Send one chat request and report the reply as events.
 * Works without React, so it can back any UI.
 *
 * Stream mode reads SSE `data:` payloads through `parseStreamEvent` until a done event.
 * JSON mode reads the whole body through `parseResponse` and reports it as one event.
 * Errors (HTTP, network, mid-stream `error` events) are thrown; aborting `signal` throws an AbortError.
 */
export async function sendChatRequest(
    body: unknown,
    options: ChatTransportOptions,
    onEvent: (event: StreamEvent) => void,
    signal?: AbortSignal,
): Promise<void> {
    const {
        endpoint,
        mode = 'stream',
        method = 'POST',
        headers,
        credentials,
        fetcher = globalThis.fetch.bind(globalThis),
        parseResponse = defaultParseResponse,
        parseStreamEvent = defaultParseStreamEvent,
        requireDoneEvent = true,
    } = options;

    const extraHeaders = typeof headers === 'function' ? await headers() : headers;
    const res = await fetcher(endpoint, {
        method,
        headers: {
            'Content-Type': 'application/json',
            Accept: mode === 'stream' ? 'text/event-stream' : 'application/json',
            ...extraHeaders,
        },
        body: JSON.stringify(body),
        credentials,
        signal,
    });
    if (!res.ok) throw await errorFromResponse(res);

    if (mode === 'json') {
        const parsed = parseResponse(await res.json());
        onEvent(typeof parsed === 'string' ? { content: parsed } : parsed);
        onEvent({ done: true });
        return;
    }

    if (!res.body) throw new ChatRequestError('Response has no body to stream', { status: res.status });
    for await (const data of readSSE(res.body)) {
        const event = parseStreamEvent(data);
        if (!event) continue;
        if (event.error) throw new ChatRequestError(event.error, { status: res.status, serverMessage: event.error });
        onEvent(event);
        if (event.done) return; // leaving the loop cancels the stream
    }
    if (requireDoneEvent) throw new ChatRequestError('Stream ended unexpectedly', { status: res.status });
    onEvent({ done: true });
}
