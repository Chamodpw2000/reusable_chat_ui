/** The `data:` payload of one SSE event; `event:`, `id:` and comment lines are ignored. */
function eventData(event: string): string {
    return event
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n');
}

/**
 * Read a server-sent-events body and yield the `data:` payload of each event.
 * Events are separated by a blank line; an event may span several `data:` lines.
 * Stopping the loop early cancels the underlying stream.
 */
export async function* readSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                finished = true;
                buffer += decoder.decode();
            } else {
                buffer += decoder.decode(value, { stream: true });
            }
            buffer = buffer.replace(/\r\n/g, '\n');

            const events = buffer.split('\n\n');
            buffer = finished ? '' : events.pop() ?? ''; // keep an incomplete event for the next read
            for (const event of events) {
                const data = eventData(event);
                if (data) yield data;
            }
            if (finished) return;
        }
    } finally {
        if (!finished) await reader.cancel().catch(() => undefined);
    }
}
