import { AwsClient } from 'aws4fetch';

/**
 * Server-side helper: a same-origin route that signs chat requests with AWS Signature V4,
 * forwards them to the Lambda Function URL (AuthType AWS_IAM) and streams the answer back.
 * The AWS keys stay on the server.
 */

export interface ChatProxyOptions {
    /** Full URL of the chat endpoint, e.g. "https://xyz.lambda-url.us-east-1.on.aws/chat/stream". */
    upstreamUrl: string;
    awsSigV4: {
        accessKeyId: string;
        secretAccessKey: string;
        sessionToken?: string;
        /** Default "us-east-1". */
        region?: string;
    };
}

const MAX_BODY_BYTES = 100_000;

const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Create a POST handler, e.g. `export const POST = createChatProxy({ upstreamUrl, awsSigV4 })`. */
export function createChatProxy({ upstreamUrl, awsSigV4 }: ChatProxyOptions): (request: Request) => Promise<Response> {
    return async function POST(request: Request): Promise<Response> {
        const { accessKeyId, secretAccessKey, sessionToken, region = 'us-east-1' } = awsSigV4 ?? {};
        if (!upstreamUrl || !accessKeyId || !secretAccessKey) {
            return json({ error: 'Chat service is not configured' }, 500);
        }

        const body = await request.text();
        if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) return json({ error: 'Request too large' }, 413);

        const aws = new AwsClient({ accessKeyId, secretAccessKey, sessionToken, region, service: 'lambda' });
        let upstream: Response;
        try {
            upstream = await aws.fetch(upstreamUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
                signal: request.signal, // stop the Lambda call if the user leaves the page
            });
        } catch (err) {
            console.error('Chat service unavailable', err);
            return json({ error: 'Chat service unavailable' }, 502);
        }

        if (!upstream.ok || !upstream.body) {
            // 403 from the Function URL usually means a signing or permission problem
            console.error(`Chat service returned ${upstream.status}`);
            return json({ error: 'Chat service error' }, upstream.status === 422 ? 422 : 502);
        }

        return new Response(upstream.body, {
            headers: {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache, no-transform',
                'X-Accel-Buffering': 'no',
            },
        });
    };
}
