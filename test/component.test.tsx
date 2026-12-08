import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatInterface } from '../src/ChatInterface';
import { sse, streamResponse } from './helpers';

afterEach(cleanup);

const typeAndSend = (text: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
};

describe('<ChatInterface>', () => {
    it('sends message, history and config, then renders the streamed reply with cited sources', async () => {
        const fetcher = vi.fn().mockResolvedValue(
            streamResponse([
                sse({ content: 'Bizllm costs $6,000 [1].' }),
                sse({ sources: [{ n: 1, title: 'Bizllm', heading: 'Pricing', snippet: 'tiers' }, { n: 2, title: 'Unused', heading: 'x' }] }),
                sse('[DONE]'),
            ]),
        );
        render(
            <ChatInterface
                endpoint="/api/chat"
                fetcher={fetcher}
                name="Insurellm Assistant"
                greeting="Hello!"
                placeholder="Ask me"
                systemPrompt="You are the Insurellm assistant."
                model={{ provider: 'openai', name: 'gpt-4.1-mini', temperature: 0 }}
                retrieval={{ topK: 8, rerank: { enabled: true } }}
            />,
        );
        expect(screen.getByPlaceholderText('Ask me')).toBeTruthy();
        typeAndSend('How much is Bizllm?');

        await screen.findByText(/Bizllm costs/);
        await waitFor(() => expect(screen.getByText('Sources')).toBeTruthy());
        expect(screen.getByText(/Pricing/)).toBeTruthy();
        expect(screen.queryByText('Unused')).toBeNull(); // only cited sources are listed

        const body = JSON.parse(fetcher.mock.calls[0][1].body);
        expect(body).toEqual({
            message: 'How much is Bizllm?',
            history: [{ role: 'assistant', content: 'Hello!' }],
            config: {
                assistantName: 'Insurellm Assistant',
                prompts: { system: 'You are the Insurellm assistant.' },
                model: { provider: 'openai', name: 'gpt-4.1-mini', temperature: 0 },
                retrieval: { topK: 8, rerank: { enabled: true } },
            },
        });
    });

    it('marks failed replies, leaves them out of history, and retries', async () => {
        const fetcher = vi
            .fn()
            .mockResolvedValueOnce(new Response('{"error":"down"}', { status: 502 }))
            .mockResolvedValueOnce(streamResponse([sse({ content: 'Works now' }), sse('[DONE]')]));
        const onError = vi.fn();
        render(<ChatInterface endpoint="/x" fetcher={fetcher} greeting="" onError={onError} errorMessage="Failed!" />);
        typeAndSend('hi');
        await screen.findByText('Failed!');
        expect(onError).toHaveBeenCalledOnce();

        fireEvent.click(screen.getByText('Retry'));
        await screen.findByText('Works now');
        expect(screen.queryByText('Failed!')).toBeNull();
        expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ message: 'hi', history: [] });
    });

    it('stops a streaming reply and keeps the partial text', async () => {
        const fetcher = vi.fn((_url: string, init: RequestInit) => {
            const encoder = new TextEncoder();
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(encoder.encode(sse({ content: 'Partial' })));
                    init.signal!.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
                },
            });
            return Promise.resolve(new Response(body));
        });
        render(<ChatInterface endpoint="/x" fetcher={fetcher as unknown as typeof fetch} />);
        typeAndSend('go');
        await screen.findByText('Partial');
        await act(async () => fireEvent.click(screen.getByText('Stop')));
        await waitFor(() => expect(screen.getByText('Send')).toBeTruthy());
        expect(screen.getByText('Partial')).toBeTruthy();
    });

    it('sends starter prompts and clears the chat', async () => {
        const fetcher = vi.fn().mockResolvedValue(streamResponse([sse({ content: 'Answer' }), sse('[DONE]')]));
        render(<ChatInterface endpoint="/x" fetcher={fetcher} greeting="Hi" starterPrompts={['What is X?']} />);
        fireEvent.click(screen.getByText('What is X?'));
        await screen.findByText('Answer');
        expect(screen.queryByText('What is X?', { selector: 'button' })).toBeNull();

        fireEvent.click(screen.getByText('Clear'));
        expect(screen.queryByText('Answer')).toBeNull();
        expect(screen.getByText('Hi')).toBeTruthy();
    });
});
