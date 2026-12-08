import { describe, expect, it, vi } from 'vitest';
import { sendChatRequest, ChatRequestError } from '../src/client';
import { defaultBuildRequestBody, mergeRagConfig, openAIParseStreamEvent } from '../src/defaults';
import { readSSE } from '../src/sse';
import type { StreamEvent } from '../src/types';
import { sse, streamResponse } from './helpers';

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

    it('yields a final event without trailing blank line', async () => {
        expect(await collect(['data: x\n\ndata: y'])).toEqual(['x', 'y']);
    });
});

describe('request body', () => {
    it('is { message, history } when no config is given (same as the original app)', () => {
        expect(defaultBuildRequestBody('hi', [{ role: 'assistant', content: 'Hello' }], {})).toEqual({
            message: 'hi',
            history: [{ role: 'assistant', content: 'Hello' }],
        });
    });

    it('adds sessionId and a compacted config', () => {
        const config = mergeRagConfig(
            { model: { name: 'a', temperature: 0 }, retrieval: { topK: 5 } },
            { model: { name: 'b' }, prompts: { system: 'S', queryRewrite: undefined }, retrieval: {} },
        );
        expect(defaultBuildRequestBody('q', [], { config, sessionId: 's1' })).toEqual({
            message: 'q',
            history: [],
            sessionId: 's1',
            config: { model: { name: 'b', temperature: 0 }, retrieval: { topK: 5 }, prompts: { system: 'S' } },
        });
    });
});

describe('sendChatRequest', () => {
    const run = async (res: Response, opts = {}) => {
        const events: StreamEvent[] = [];
        const fetcher = vi.fn().mockResolvedValue(res);
        await sendChatRequest({ message: 'x' }, { endpoint: '/api/chat', fetcher, ...opts }, (e) => events.push(e));
        return { events, fetcher };
    };

    it('posts JSON and streams content, sources and done', async () => {
        const { events, fetcher } = await run(
            streamResponse([sse({ content: 'Hel' }), sse({ content: 'lo [1]' }), sse({ sources: [{ n: 1, title: 'T' }] }), sse('[DONE]')]),
            { headers: async () => ({ Authorization: 'Bearer t' }) },
        );
        expect(events).toEqual([{ content: 'Hel' }, { content: 'lo [1]' }, { sources: [{ n: 1, title: 'T' }] }, { done: true }]);
        const [url, init] = fetcher.mock.calls[0];
        expect(url).toBe('/api/chat');
        expect(init.method).toBe('POST');
        expect(init.headers).toMatchObject({ 'Content-Type': 'application/json', Authorization: 'Bearer t' });
        expect(JSON.parse(init.body)).toEqual({ message: 'x' });
    });

    it('throws on mid-stream error events', async () => {
        await expect(run(streamResponse([sse({ content: 'a' }), sse({ error: 'boom' }), sse('[DONE]')]))).rejects.toThrow('boom');
    });

    it('throws when the stream ends without [DONE], unless requireDoneEvent is false', async () => {
        await expect(run(streamResponse([sse({ content: 'a' })]))).rejects.toThrow('Stream ended unexpectedly');
        const { events } = await run(streamResponse([sse({ content: 'a' })]), { requireDoneEvent: false });
        expect(events).toEqual([{ content: 'a' }, { done: true }]);
    });

    it('reports HTTP errors with status and server message', async () => {
        const err = await run(new Response(JSON.stringify({ error: 'Chat service error' }), { status: 502 })).catch((e) => e);
        expect(err).toBeInstanceOf(ChatRequestError);
        expect(err.status).toBe(502);
        expect(err.serverMessage).toBe('Chat service error');
    });

    it('supports json mode', async () => {
        const { events } = await run(new Response(JSON.stringify({ reply: 'Hi', sources: [{ n: 1 }] })), { mode: 'json' });
        expect(events).toEqual([{ content: 'Hi', sources: [{ n: 1 }] }, { done: true }]);
    });

    it('parses OpenAI-style streams', async () => {
        const { events } = await run(
            streamResponse([sse({ choices: [{ delta: { content: 'A' } }] }), sse({ choices: [{ delta: {} }] }), sse('[DONE]')]),
            { parseStreamEvent: openAIParseStreamEvent },
        );
        expect(events.map((e) => e.content ?? (e.done ? 'DONE' : ''))).toEqual(['A', '', 'DONE']);
    });
});
