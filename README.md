# reusable-chat-ui

A drop-in React chat component for RAG (retrieval-augmented generation) apps.

- Streams answers over server-sent events (SSE), or takes one JSON response.
- Renders markdown, `[n]` citation markers and the sources the answer used.
- Sends your **prompts, model, embedding and retrieval settings** to the backend with every request, so one component works for any domain, any model and any vector store.
- Includes a headless hook (`useRagChat`) for custom UIs and a server proxy helper (`reusable-chat-ui/server`) that keeps API keys and AWS credentials off the browser.

It calls the API exactly the way the original Insurellm chatbot does: `POST {message, history}`, then reads `data: {"content": ...}`, `data: {"sources": [...]}` and `data: [DONE]` events.

## Install

```bash
npm install reusable-chat-ui
# only if you sign backend requests with AWS SigV4 (Lambda Function URL with IAM auth):
npm install aws4fetch
```

React 18 or 19 is required. No Tailwind or other CSS framework is needed.

## Quick start (Next.js App Router)

```tsx
// app/page.tsx
import { ChatInterface } from 'reusable-chat-ui';
import 'reusable-chat-ui/styles.css';

export default function Page() {
    return (
        <div style={{ height: '100dvh', padding: 16 }}>
            <ChatInterface
                endpoint="/api/chat"
                name="Insurellm Assistant"
                placeholder="Ask about products, employees or contracts…"
                greeting="Hello! Ask me anything about Insurellm."
                starterPrompts={['What is Bizllm?', 'Who is the CEO?']}
                domain="Insurellm, an insurance technology company"
                systemPrompt="You are the Insurellm knowledge assistant. Answer ONLY from the numbered context passages…"
                queryRewritePrompt="Rewrite the user's latest message into a standalone search query…"
                model={{ provider: 'openai', name: 'gpt-4.1-mini', temperature: 0 }}
                embedding={{ provider: 'openai', model: 'text-embedding-3-small', dimensions: 1536 }}
                retrieval={{ searchType: 'hybrid', vectorK: 20, keywordK: 20, topK: 8, maxPerDocument: 2,
                             rerank: { enabled: true, model: 'cohere.rerank-v3-5:0', topN: 8 } }}
                historyConfig={{ maxMessages: 6, maxCharsPerMessage: 1500, rewriteQuery: true }}
                maxHistoryMessages={20}
            />
        </div>
    );
}
```

```ts
// app/api/chat/route.ts — same-origin proxy to your backend (replaces the hand-written route)
import { createChatProxy } from 'reusable-chat-ui/server';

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

The component is a client component (the bundle starts with `'use client'`), so it can be rendered straight from a Server Component page. It also works in Vite, CRA, Remix and other React apps.

## Props

### Connection

| Prop | Type | Default | Description |
|---|---|---|---|
| `endpoint` | `string` | **required** | Chat endpoint URL, e.g. `/api/chat` or `http://localhost:8000/chat/stream`. |
| `mode` | `'stream' \| 'json'` | `'stream'` | SSE streaming, or one JSON response (`{ reply, sources? }`). |
| `method` | `string` | `'POST'` | HTTP method. |
| `headers` | `Record<string,string> \| () => Promise<Record<string,string>>` | | Extra headers. A function is called before every request (e.g. for a fresh auth token). |
| `credentials` | `RequestCredentials` | | Passed to `fetch` (e.g. `'include'` for cookies). |
| `fetcher` | `typeof fetch` | global `fetch` | Custom fetch. |
| `sessionId` | `string` | | Sent as `sessionId` for backends with server-side state. |
| `maxHistoryMessages` | `number` | all | Send at most the last N history messages. The original Python backend rejects more than 20. |
| `includeGreetingInHistory` | `boolean` | `true` | Send the greeting as the first `assistant` history item (as the original app does). |
| `buildRequestBody` | `(message, history, { config, sessionId }) => unknown` | see below | Change the request body shape. |
| `parseStreamEvent` | `(data: string) => StreamEvent \| null` | see below | Parse one SSE `data:` payload. `openAIParseStreamEvent` and `plainTextParseStreamEvent` are exported. |
| `parseResponse` | `(data: unknown) => string \| StreamEvent` | `data.reply` | JSON mode parser. |
| `requireDoneEvent` | `boolean` | `true` | Treat a stream that ends without `[DONE]` as an error. |

### RAG settings (sent as `config`)

Every one of these is optional. Set ones are merged into `config` in the request body; unset ones are not sent.

| Prop | Sent as | Description |
|---|---|---|
| `name` | `config.assistantName` | Assistant name, also shown in the header. |
| `domain` | `config.domain` | What the assistant knows about. |
| `language` | `config.language` | Reply language. |
| `systemPrompt` | `config.prompts.system` | System prompt for the answering model. |
| `queryRewritePrompt` | `config.prompts.queryRewrite` | Turns follow-ups into standalone search queries. |
| `answerPromptTemplate` | `config.prompts.answerTemplate` | Final user message, e.g. `"Context:\n{context}\n\nQuestion: {question}"`. |
| `contextTemplate` | `config.prompts.contextTemplate` | Format of one passage, e.g. `"[{n}]\n{content}"`. |
| `noAnswerMessage` | `config.prompts.noAnswer` | Reply when the documents don't have the answer. |
| `prompts` | `config.prompts` | Any other named prompts (guardrails, routing, summarising…). |
| `model` | `config.model` | `{ provider, name, temperature, maxTokens, topP, stop, … }` |
| `rewriteModel` | `config.rewriteModel` | Model for query rewriting, if different. |
| `embedding` | `config.embedding` | `{ provider, model, dimensions, … }` |
| `retrieval` | `config.retrieval` | `{ knowledgeBase, namespace, searchType, topK, vectorK, keywordK, rrfK, maxPerDocument, scoreThreshold, filters, rerank: { enabled, provider, model, topN } }` |
| `chunking` | `config.chunking` | `{ strategy, maxTokens, overlapTokens, minTokens }` |
| `historyConfig` | `config.history` | `{ maxMessages, maxCharsPerMessage, rewriteQuery }` |
| `citations` | `config.citations` | `{ enabled, returnSources, snippetChars }` |
| `metadata` | `config.metadata` | Anything else (tenant, user id, feature flags…). |
| `rag` | `config` | A whole `RagConfig` object. The props above override its fields. |

Every config object also accepts extra keys, so provider-specific options pass straight through.

The placeholders `{assistant_name}`, `{domain}`, `{context}`, `{question}`, `{conversation}` and `{language}` are a suggested convention. The component sends prompts unchanged; your backend fills them in.

### UI

| Prop | Default | Description |
|---|---|---|
| `title` | `name` | Header text. |
| `placeholder` | `'Type your message...'` | Input placeholder. |
| `greeting` | `'Hello! How can I assist you today?'` | First assistant message. `""` for none. |
| `initialMessages` | | Start from a saved conversation. |
| `errorMessage` | `'Sorry, something went wrong. Please try again.'` | Shown when a request fails before any text arrives. |
| `starterPrompts` | | Clickable example questions, shown until the first message. |
| `showSources` | `true` | `[n]` markers and the sources list. |
| `sourcesDisplay` | `'cited'` | `'cited'` lists only cited sources; `'all'` lists every source. |
| `showHeader`, `showCopyButton`, `showClearButton`, `showStopButton`, `showRetryButton` | `true` | Toggle parts of the UI. |
| `headerActions`, `footer` | | Extra React content in the header / under the input. |
| `renderMessage(message, chat)` | | Replace a bubble's content (return `undefined` for the default). |
| `renderMessageActions(message, chat)` | | Add content under replies, e.g. thumbs up/down. |
| `markdownComponents`, `remarkPlugins` | | Override markdown rendering or add plugins. |
| `labels` | English | Translate every UI string: `send, stop, clear, copy, copied, retry, thinking, typing, sources, stopped, inputAriaLabel`. |
| `theme` | | Colours, radius and font; see Theming. |
| `colorScheme` | `'light'` | `'light'`, `'dark'` or `'auto'` (follow the OS). |
| `maxInputLength`, `autoFocus`, `disabled` | | Input behaviour. |
| `className`, `style` | | Outer container. The component fills its parent's height. |
| `chatRef(chat)` | | Receives the chat state and actions (`send`, `stop`, `reset`, `retry`, `setMessages`…). |

### Callbacks

`onSend(message)`, `onResponse(message)` (reply finished), `onStreamEvent(event)`, `onError(error)`, `onMessagesChange(messages)` (for persistence).

## API contract

### Request

```http
POST /api/chat
Content-Type: application/json
Accept: text/event-stream
```

```json
{
  "message": "How much does it cost?",
  "history": [
    { "role": "assistant", "content": "Hello! Ask me anything about Insurellm." },
    { "role": "user", "content": "what is bizllm?" },
    { "role": "assistant", "content": "Bizllm is ... [1]" }
  ],
  "sessionId": "optional",
  "config": {
    "assistantName": "Insurellm Assistant",
    "prompts": { "system": "...", "queryRewrite": "..." },
    "model": { "provider": "openai", "name": "gpt-4.1-mini", "temperature": 0 },
    "retrieval": { "topK": 8, "rerank": { "enabled": true } }
  }
}
```

`history` is every earlier message, excluding failed replies. With no RAG props set, the body is exactly `{ message, history }`, the same as the original app.

### Streaming response (`mode="stream"`)

`Content-Type: text/event-stream`. Each event is one `data:` line holding JSON, followed by a blank line:

```
data: {"content": "Bizllm has three pricing tiers:\n- Business"}

data: {"content": " Tier: $6,000/month [1]"}

data: {"sources": [{"n": 1, "title": "Bizllm", "heading": "Pricing", "doc_path": "products/Bizllm.md", "score": 0.91, "snippet": "## Pricing ..."}]}

data: {"metadata": {"rewrittenQuery": "How much does Bizllm cost?"}}

data: [DONE]

```

| Event | Effect |
|---|---|
| `{"content": "..."}` | Appended to the reply. |
| `{"sources": [...]}` | Sources for the reply. `n` matches the `[n]` citations. Optional fields: `title`, `heading`, `doc_path`, `url`, `score`, `snippet`. |
| `{"metadata": {...}}` | Merged into `message.metadata` (optional). |
| `{"error": "..."}` | The reply is marked as failed. |
| `[DONE]` | The reply is complete. |

For other formats, pass `parseStreamEvent`. For example, `openAIParseStreamEvent` reads OpenAI chat-completion chunks directly.

### JSON response (`mode="json"`)

```json
{ "reply": "Bizllm costs $6,000/month [1]", "sources": [ ... ] }
```

### Errors

A non-2xx status marks the reply as failed and shows `errorMessage` (or keeps any partial text). `onError` receives a `ChatRequestError` with `status` and `serverMessage` (read from `{ error }`, `{ message }` or `{ detail }` in the body).

## Backend example (FastAPI)

The existing Python backend ignores unknown fields, so it keeps working unchanged. To use the settings, accept `config`:

```python
from pydantic import BaseModel, Field

class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    history: list[HistoryItem] = Field(default_factory=list, max_length=20)
    sessionId: str | None = None
    config: dict = Field(default_factory=dict)

@app.post("/chat/stream")
def chat_stream(req: ChatRequest):
    cfg = req.config
    prompts = cfg.get("prompts", {})
    system = prompts.get("system", ANSWER_SYSTEM)
    model = cfg.get("model", {}).get("name", CHAT_MODEL)
    top_k = cfg.get("retrieval", {}).get("topK", RERANK_TOP)
    ...
```

> **Security:** prompts and model settings come from the browser, so any user can change them.
> For a public app, decide on the server which values it trusts, for example with `transformBody` in the proxy:
>
> ```ts
> export const POST = createChatProxy({
>     upstreamUrl: process.env.CHAT_API_URL!,
>     transformBody: (body) => ({ ...body, config: { ...(body.config as object), prompts: { system: SERVER_SYSTEM_PROMPT }, model: { name: 'gpt-4.1-mini' } } }),
> });
> ```

## Server proxy: `createChatProxy(options)`

Returns a `(request: Request) => Promise<Response>` handler for Next.js App Router, Remix, SvelteKit, Hono, Bun, Deno or Cloudflare Workers.

| Option | Default | Description |
|---|---|---|
| `upstreamUrl` | **required** | Full backend URL. |
| `headers` | | Headers for the backend (object or `(request) => object`), e.g. an API key. |
| `awsSigV4` | | `{ accessKeyId, secretAccessKey, sessionToken?, region = 'us-east-1', service = 'lambda' }`. Needs `aws4fetch`. |
| `maxBodyBytes` | `100000` | Larger bodies get 413. |
| `transformBody` | | Rewrite the parsed body before forwarding. |
| `passthroughStatuses` | `[400, 401, 403, 413, 422, 429]` | Backend statuses passed through; others become 502. |
| `fetcher`, `onError` | | Custom fetch; error logging. |

SSE responses are streamed through with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`. If the user leaves the page, the backend call is cancelled.

## Headless usage

```tsx
import { useRagChat } from 'reusable-chat-ui';

function MyChat() {
    const chat = useRagChat({ endpoint: '/api/chat', rag: { prompts: { system: '…' } } });
    return (
        <>
            {chat.messages.map((m) => <p key={m.id}>{m.role}: {m.content}</p>)}
            <input value={chat.input} onChange={(e) => chat.setInput(e.target.value)} />
            <button onClick={() => chat.send()} disabled={chat.isLoading}>Send</button>
            {chat.isLoading && <button onClick={chat.stop}>Stop</button>}
        </>
    );
}
```

Without React, `sendChatRequest(body, options, onEvent, signal)` and `readSSE(stream)` are exported too.

## Theming

Use the `theme` prop:

```tsx
<ChatInterface theme={{ primary: '#7c3aed', userBubble: '#7c3aed', assistantBubble: '#f3f4f6', assistantText: '#111827', radius: '12px', fontFamily: 'Poppins, sans-serif' }} />
```

Or set CSS variables on `.rcu-root`: `--rcu-primary`, `--rcu-bg`, `--rcu-user-bg`, `--rcu-assistant-bg`, `--rcu-error-bg`, `--rcu-text`, `--rcu-muted`, `--rcu-border`, `--rcu-input-bg`, `--rcu-input-area-bg`, `--rcu-source-bg`, `--rcu-scrollbar`, `--rcu-radius`, `--rcu-bubble-radius`, `--rcu-font`, `--rcu-font-size`. Every element has an `rcu-*` class for further styling.

## Development

```bash
npm install
npm test          # vitest
npm run typecheck
npm run build     # dist/index.js, dist/server.js, dist/styles.css + .d.ts
npm pack          # try the tarball in another app: npm install ../reusable_chat_ui/reusable-chat-ui-0.1.0.tgz
```
