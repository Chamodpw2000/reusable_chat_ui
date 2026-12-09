# rag-ui-cpw

A drop-in React chat component for RAG chatbots backed by an AWS Lambda Function URL.

- Streams answers over server-sent events (SSE) and renders them as markdown.
- Shows `[n]` citation markers and the sources the answer cites. Each source expands to show its passage.
- Has Stop, Retry, Copy and Clear buttons, plus starter prompts, theming and editable labels.
- Includes a server proxy (`rag-ui-cpw/server`) that signs requests with AWS SigV4, so the AWS keys stay on the server.

## Install

```bash
npm install rag-ui-cpw
```

Needs React 18 or 19. No Tailwind or other CSS framework is needed.

## Usage (Next.js App Router)

**1. The page**

```tsx
// app/page.tsx
import { ChatInterface } from 'rag-ui-cpw';
import 'rag-ui-cpw/styles.css';

export default function Page() {
    return (
        <div style={{ height: '100dvh', padding: 16 }}>
            <ChatInterface
                endpoint="/api/chat"
                name="Insurellm Assistant"
                placeholder="Ask about products, employees or contracts…"
                greeting="Hello! Ask me anything about Insurellm, its employees, products or contracts."
                starterPrompts={['What is Bizllm?', 'Who is the CEO?']}
                maxHistoryMessages={20}
            />
        </div>
    );
}
```

The component fills its parent's height, so give the parent a height. It is a client component (the bundle starts with `'use client'`), so a Server Component page can render it directly.

**2. The API route**

```ts
// app/api/chat/route.ts
import { createChatProxy } from 'rag-ui-cpw/server';

export const runtime = 'nodejs';

export const POST = createChatProxy({
    upstreamUrl: `${process.env.CHAT_API_URL}/chat/stream`,
    awsSigV4: {
        accessKeyId: process.env.CHAT_API_ACCESS_KEY_ID!,
        secretAccessKey: process.env.CHAT_API_SECRET_ACCESS_KEY!,
        region: process.env.CHAT_API_REGION ?? 'us-east-1',
    },
});
```

```bash
# .env.local
CHAT_API_URL=https://<id>.lambda-url.us-east-1.on.aws
CHAT_API_ACCESS_KEY_ID=...
CHAT_API_SECRET_ACCESS_KEY=...
CHAT_API_REGION=us-east-1
```

The IAM user behind these keys needs `lambda:InvokeFunctionUrl` on the function.

## `<ChatInterface>` props

| Prop | Type | Default | Description |
|---|---|---|---|
| `endpoint` | `string` | **required** | Chat endpoint, usually the proxy route `/api/chat`. |
| `headers` | `Record<string,string>` or `() => Promise<Record<string,string>>` | | Extra request headers. A function is called before every request (e.g. for a fresh auth token). |
| `maxHistoryMessages` | `number` | all | Send only the last N messages as history. The Lambda rejects more than 20, so set `20` to keep long chats working. |
| `name` | `string` | `'Assistant'` | Shown in the header. |
| `placeholder` | `string` | `'Type your message...'` | Input placeholder. |
| `greeting` | `string` | `'Hello! How can I assist you today?'` | First assistant message. `""` for none. |
| `starterPrompts` | `string[]` | | Clickable example questions, shown until the first message. |
| `theme` | `Partial<ChatTheme>` | | Colours, radius and font; see Theming. |
| `labels` | `Partial<ChatLabels>` | English | Button and status text: `send, stop, clear, copy, copied, retry, thinking, typing, sources, stopped, inputAriaLabel`. |
| `className` | `string` | | Extra classes for the outer container. |

## How it calls the API

The component sends:

```http
POST /api/chat
Content-Type: application/json

{
  "message": "How much does it cost?",
  "history": [
    { "role": "assistant", "content": "Hello! Ask me anything about Insurellm." },
    { "role": "user", "content": "what is bizllm?" },
    { "role": "assistant", "content": "Bizllm is ... [1]" }
  ]
}
```

`history` is every earlier message, including the greeting. Failed replies are left out.

It expects `text/event-stream` back. Each event is one `data:` line followed by a blank line:

```
data: {"content": "Bizllm has three pricing tiers:\n- Business"}

data: {"content": " Tier: $6,000/month [1]"}

data: {"sources": [{"n": 1, "title": "Bizllm", "heading": "Pricing", "doc_path": "products/Bizllm.md", "score": 0.91, "snippet": "## Pricing ..."}]}

data: [DONE]

```

| Event | Effect |
|---|---|
| `{"content": "..."}` | Appended to the reply. |
| `{"sources": [...]}` | Sources for the reply. `n` matches the `[n]` citations; only cited sources are listed. |
| `{"error": "..."}` | The reply is marked as failed. |
| `[DONE]` | The reply is complete. |

The reply is marked as failed, with a Retry button, if:

- the response status is not 2xx,
- an `error` event arrives, or
- the stream ends before `[DONE]`.

Any text received before the failure is kept.

## `createChatProxy({ upstreamUrl, awsSigV4 })`

Returns a `POST(request: Request) => Promise<Response>` handler. It:

- signs the request with AWS SigV4 (service `lambda`, default region `us-east-1`) and forwards the body unchanged;
- streams the SSE answer back with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`;
- cancels the Lambda call if the user leaves the page;
- returns these JSON errors:

| Status | Body | When |
|---|---|---|
| 500 | `{"error":"Chat service is not configured"}` | URL or keys are missing. |
| 413 | `{"error":"Request too large"}` | Body over 100 kB. |
| 502 | `{"error":"Chat service unavailable"}` | The Lambda could not be reached. |
| 422 | `{"error":"Chat service error"}` | The Lambda rejected the input. |
| 502 | `{"error":"Chat service error"}` | Any other Lambda error. A 403 usually means a signing or permission problem. |

## Theming

```tsx
<ChatInterface
    endpoint="/api/chat"
    theme={{ primary: '#7c3aed', userBubble: '#7c3aed', assistantBubble: '#f3f4f6', assistantText: '#111827', radius: '12px', fontFamily: 'Poppins, sans-serif' }}
/>
```

Available `theme` keys: `primary`, `primaryText`, `background`, `headerBackground`, `inputAreaBackground`, `inputBackground`, `text`, `mutedText`, `border`, `userBubble`, `userText`, `assistantBubble`, `assistantText`, `errorBubble`, `errorText`, `sourceBackground`, `radius`, `bubbleRadius`, `fontFamily`, `fontSize`.

Each one sets a CSS variable on `.rcu-root` (`--rcu-primary`, `--rcu-user-bg`, …), so you can also set them from your own CSS. Every element has an `rcu-*` class for further styling.

## Development

```bash
npm install
npm test          # vitest
npm run typecheck
npm run build     # dist/index.js, dist/server.js, dist/styles.css + .d.ts
npm pack          # try the tarball in another app: npm install ../reusable_chat_ui/rag-ui-cpw-0.1.0.tgz
```
