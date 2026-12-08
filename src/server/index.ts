/**
 * Server-side helper: a same-origin route that forwards chat requests to your RAG backend
 * and streams the answer back. It keeps backend URLs and credentials (API keys, AWS keys) off the browser.
 *
 * Works with any framework that uses Web Request/Response handlers: Next.js App Router,
 * Remix, SvelteKit, Hono, Bun, Deno, Cloudflare Workers.
 */

export interface AwsSigV4Options {
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
    /** Default "us-east-1". */
    region?: string;
    /** Default "lambda" (for Lambda Function URLs with AuthType AWS_IAM). */
    service?: string;
}

export interface ChatProxyOptions {
    /** Full URL of the backend chat endpoint, e.g. "https://xyz.lambda-url.us-east-1.on.aws/chat/stream". */
    upstreamUrl: string;
    /** Headers sent to the backend, e.g. { Authorization: `Bearer ${process.env.API_KEY}` }. */
    headers?: Record<string, string> | ((request: Request) => Record<string, string> | Promise<Record<string, string>>);
    /** Sign requests with AWS Signature V4 (needs the optional `aws4fetch` package). */
    awsSigV4?: AwsSigV4Options;
    /** Reject bodies larger than this, in bytes. Default 100000. */
    maxBodyBytes?: number;
    /**
     * Change the body before it is forwarded. Use it to set server-owned values that the browser must
     * not control, e.g. force the system prompt or model, or drop `config` entirely.
     */
    transformBody?: (body: Record<string, unknown>, request: Request) => unknown | Promise<unknown>;
    /** Backend statuses passed to the browser as they are. Any other error status becomes 502. Default [400, 401, 403, 413, 422, 429]. */
    passthroughStatuses?: number[];
    /** Custom fetch for the backend call. */
    fetcher?: typeof fetch;
    /** Called when the backend can't be reached or returns an error. */
    onError?: (error: unknown, context: { status?: number }) => void;
}

const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Create a POST handler, e.g. `export const POST = createChatProxy({ upstreamUrl: process.env.CHAT_API_URL! })`. */
export function createChatProxy(options: ChatProxyOptions): (request: Request) => Promise<Response> {
    const {
        upstreamUrl,
        maxBodyBytes = 100_000,
        transformBody,
        passthroughStatuses = [400, 401, 403, 413, 422, 429],
        onError,
    } = options;

    let signedFetch: Promise<typeof fetch> | undefined;
    const getFetch = (): Promise<typeof fetch> => {
        if (options.fetcher) return Promise.resolve(options.fetcher);
        if (!options.awsSigV4) return Promise.resolve(globalThis.fetch.bind(globalThis));
        signedFetch ??= import('aws4fetch')
            .then(({ AwsClient }) => {
                const { accessKeyId, secretAccessKey, sessionToken, region = 'us-east-1', service = 'lambda' } =
                    options.awsSigV4!;
                const aws = new AwsClient({ accessKeyId, secretAccessKey, sessionToken, region, service });
                return ((input: RequestInfo | URL, init?: RequestInit) =>
                    aws.fetch(input as RequestInfo, init)) as typeof fetch;
            })
            .catch((err) => {
                signedFetch = undefined;
                throw new Error(`awsSigV4 needs the "aws4fetch" package: npm install aws4fetch (${String(err)})`);
            });
        return signedFetch;
    };

    return async function POST(request: Request): Promise<Response> {
        if (!upstreamUrl) return json({ error: 'Chat service is not configured' }, 500);

        let body = await request.text();
        if (new TextEncoder().encode(body).length > maxBodyBytes) return json({ error: 'Request too large' }, 413);

        if (transformBody) {
            let parsed: unknown;
            try {
                parsed = JSON.parse(body);
            } catch {
                return json({ error: 'Invalid JSON body' }, 400);
            }
            if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                return json({ error: 'Invalid JSON body' }, 400);
            }
            body = JSON.stringify(await transformBody(parsed as Record<string, unknown>, request));
        }

        let upstream: Response;
        try {
            const doFetch = await getFetch();
            const extra = typeof options.headers === 'function' ? await options.headers(request) : options.headers;
            upstream = await doFetch(upstreamUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: request.headers.get('accept') ?? 'text/event-stream',
                    ...extra,
                },
                body,
                signal: request.signal, // stop the backend call if the user leaves the page
            });
        } catch (err) {
            onError?.(err, {});
            return json({ error: 'Chat service unavailable' }, 502);
        }

        if (!upstream.ok || !upstream.body) {
            onError?.(new Error(`Upstream returned ${upstream.status}`), { status: upstream.status });
            const status = passthroughStatuses.includes(upstream.status) ? upstream.status : 502;
            return json({ error: 'Chat service error' }, status);
        }

        const contentType = upstream.headers.get('content-type') ?? 'text/event-stream';
        const headers: Record<string, string> = { 'Content-Type': contentType };
        if (contentType.includes('text/event-stream')) {
            headers['Cache-Control'] = 'no-cache, no-transform';
            headers['X-Accel-Buffering'] = 'no';
        }
        return new Response(upstream.body, { status: upstream.status, headers });
    };
}
