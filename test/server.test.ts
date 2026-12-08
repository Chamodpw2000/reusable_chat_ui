import { describe, expect, it, vi } from 'vitest';
import { createChatProxy } from '../src/server';
import { sse, streamResponse } from './helpers';

const req = (body: string) => new Request('http://localhost/api/chat', { method: 'POST', body });

describe('createChatProxy', () => {
    it('forwards the body and streams the SSE response back', async () => {
        const fetcher = vi.fn().mockResolvedValue(streamResponse([sse({ content: 'hi' }), sse('[DONE]')]));
        const POST = createChatProxy({ upstreamUrl: 'https://backend/chat/stream', fetcher, headers: { 'x-api-key': 'k' } });
        const res = await POST(req('{"message":"q","history":[]}'));
        expect(res.headers.get('content-type')).toBe('text/event-stream');
        expect(res.headers.get('cache-control')).toBe('no-cache, no-transform');
        expect(await res.text()).toBe(sse({ content: 'hi' }) + sse('[DONE]'));
        const [url, init] = fetcher.mock.calls[0];
        expect(url).toBe('https://backend/chat/stream');
        expect(init.headers['x-api-key']).toBe('k');
        expect(init.body).toBe('{"message":"q","history":[]}');
    });

    it('lets the server override config', async () => {
        const fetcher = vi.fn().mockResolvedValue(streamResponse([sse('[DONE]')]));
        const POST = createChatProxy({
            upstreamUrl: 'https://backend',
            fetcher,
            transformBody: (b) => ({ ...b, config: { ...(b.config as object), prompts: { system: 'server' } } }),
        });
        await POST(req('{"message":"q","config":{"prompts":{"system":"evil"},"model":{"name":"m"}}}'));
        expect(JSON.parse(fetcher.mock.calls[0][1].body).config).toEqual({ prompts: { system: 'server' }, model: { name: 'm' } });
    });

    it('maps errors like the original route', async () => {
        const big = createChatProxy({ upstreamUrl: 'u', maxBodyBytes: 5, fetcher: vi.fn() });
        expect((await big(req('123456'))).status).toBe(413);

        const down = createChatProxy({ upstreamUrl: 'u', fetcher: vi.fn().mockRejectedValue(new Error('x')) });
        expect((await down(req('{}'))).status).toBe(502);

        const r422 = createChatProxy({ upstreamUrl: 'u', fetcher: vi.fn().mockResolvedValue(new Response('', { status: 422 })) });
        expect((await r422(req('{}'))).status).toBe(422);

        const r500 = createChatProxy({ upstreamUrl: 'u', fetcher: vi.fn().mockResolvedValue(new Response('', { status: 500 })) });
        const res = await r500(req('{}'));
        expect(res.status).toBe(502);
        expect(await res.json()).toEqual({ error: 'Chat service error' });
    });
});
