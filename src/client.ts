import { readSSE } from './sse';
import type { ChatHistoryItem, HeadersInput, StreamEvent } from './types';

/**
 * POST { message, history } and report the streamed reply as events.
 * The API answers with SSE: `data: {"content": ...}` chunks, one `data: {"sources": [...]}`,
 * then `data: [DONE]`. A `data: {"error": ...}` event, a non-2xx status or a stream that
 * closes before [DONE] is thrown as an error. Aborting `signal` throws an AbortError.
 */
export async function sendChatRequest(
    endpoint: string,
    headers: HeadersInput | undefined,
    message: string,
    history: ChatHistoryItem[],
    onEvent: (event: StreamEvent) => void,
    signal: AbortSignal,
): Promise<void> {
    const extraHeaders = typeof headers === 'function' ? await headers() : headers;
    const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...extraHeaders },
        body: JSON.stringify({ message, history }),
        signal,
    });
    if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
    if (!res.body) throw new Error('Response has no body to stream');

    for await (const data of readSSE(res.body)) {
        if (data === '[DONE]') return; // leaving the loop cancels the stream
        const event = JSON.parse(data) as StreamEvent;
        if (event.error) throw new Error(event.error);
        onEvent(event);
    }
    throw new Error('Stream ended unexpectedly');
}
