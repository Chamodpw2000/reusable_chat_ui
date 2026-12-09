import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChatProxy } from '../src/server';
import { sse, streamResponse } from './helpers';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const req = (body: string) => new Request('http://localhost/api/chat', { method: 'POST', body });
const awsSigV4 = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret', region: 'us-east-1' };
const upstreamUrl = 'https://abc.lambda-url.us-east-1.on.aws/chat/stream';

describe('createChatProxy', () => {
    it('signs the request for Lambda and streams the SSE response back', async () => {
        const fetchMock = vi.fn().mockResolvedValue(streamResponse([sse({ content: 'hi' }), sse('[DONE]')]));
        vi.stubGlobal('fetch', fetchMock);
        const POST = createChatProxy({ upstreamUrl, awsSigV4 });

        const res = await POST(req('{"message":"q","history":[]}'));
        expect(res.headers.get('content-type')).toBe('text/event-stream');
        expect(res.headers.get('cache-control')).toBe('no-cache, no-transform');
        expect(await res.text()).toBe(sse({ content: 'hi' }) + sse('[DONE]'));

        const signed = fetchMock.mock.calls[0][0] as Request;
        expect(signed.url).toBe(upstreamUrl);
        expect(signed.method).toBe('POST');
        expect(signed.headers.get('authorization')).toMatch(
            /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/us-east-1\/lambda\/aws4_request/,
        );
        expect(await signed.text()).toBe('{"message":"q","history":[]}');
    });

    it('maps errors like the original route', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const unconfigured = createChatProxy({ upstreamUrl: '', awsSigV4 });
        expect((await unconfigured(req('{}'))).status).toBe(500);

        const POST = createChatProxy({ upstreamUrl, awsSigV4 });
        expect((await POST(req('x'.repeat(100_001)))).status).toBe(413);

        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
        expect((await POST(req('{}'))).status).toBe(502);

        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 422 })));
        expect((await POST(req('{}'))).status).toBe(422);

        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 403 })));
        const res = await POST(req('{}'));
        expect(res.status).toBe(502);
        expect(await res.json()).toEqual({ error: 'Chat service error' });
    });
});
