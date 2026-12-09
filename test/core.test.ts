import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendChatRequest } from '../src/client';
import { readSSE } from '../src/sse';
import type { StreamEvent } from '../src/types';
import { sse, streamResponse } from './helpers';

afterEach(() => vi.unstubAllGlobals());

async function collect(chunks: string[]) {
    const out: string[] = [];
    for await (const d of readSSE(streamResponse(chunks).body!)) out.push(d);
    return out;
}

describe('readSSE', () => {
    it('splits events across chunk boundaries and CRLF', async () => {
        expect(await collect(['data: {"a":', '1}\r', '\n\r\ndata: [DO', 'NE]\n\n'])).toEqual(['{"a":1}', '[DONE]']);
    });

    it('joins multi-line data and ignores other fields', async () => {
        expect(await collect(['event: msg\nid: 1\ndata: line1\ndata: line2\n\n: comment\n\n'])).toEqual([
            'line1\nline2',
        ]);
    });
});

describe('sendChatRequest', () => {
    const run = async (res: Response, headers?: Parameters<typeof sendChatRequest>[1]) => {
        const fetchMock = vi.fn().mockResolvedValue(res);
        vi.stubGlobal('fetch', fetchMock);
        const events: StreamEvent[] = [];
        const history = [{ role: 'assistant' as const, content: 'Hello' }];
        await sendChatRequest('/api/chat', headers, 'hi', history, (e) => events.push(e), new AbortController().signal);
        return { events, fetchMock };
    };

    it('posts { message, history } and streams content and sources until [DONE]', async () => {
        const { events, fetchMock } = await run(
            streamResponse([sse({ content: 'Hel' }), sse({ content: 'lo [1]' }), sse({ sources: [{ n: 1, title: 'T' }] }), sse('[DONE]')]),
            async () => ({ Authorization: 'Bearer t' }),
        );
        expect(events).toEqual([{ content: 'Hel' }, { content: 'lo [1]' }, { sources: [{ n: 1, title: 'T' }] }]);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('/api/chat');
        expect(init.method).toBe('POST');
        expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer t' });
        expect(JSON.parse(init.body)).toEqual({ message: 'hi', history: [{ role: 'assistant', content: 'Hello' }] });
    });

    it('throws on mid-stream error events', async () => {
        await expect(run(streamResponse([sse({ content: 'a' }), sse({ error: 'boom' }), sse('[DONE]')]))).rejects.toThrow('boom');
    });

    it('throws when the stream ends without [DONE]', async () => {
        await expect(run(streamResponse([sse({ content: 'a' })]))).rejects.toThrow('Stream ended unexpectedly');
    });

    it('throws on HTTP errors', async () => {
        await expect(run(new Response('{"error":"x"}', { status: 502 }))).rejects.toThrow('Request failed with status 502');
    });
});
