import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatInterface } from '../src/ChatInterface';
import { sse, streamResponse } from './helpers';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const mockFetch = (impl: ReturnType<typeof vi.fn>) => {
    vi.stubGlobal('fetch', impl);
    return impl;
};

const typeAndSend = (text: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
};

const bodyOf = (fetchMock: ReturnType<typeof vi.fn>, call = 0) => JSON.parse(fetchMock.mock.calls[call][1].body);

describe('<ChatInterface>', () => {
    it('sends { message, history } and renders the streamed reply with cited sources', async () => {
        const fetchMock = mockFetch(
            vi.fn().mockResolvedValue(
                streamResponse([
                    sse({ content: 'Bizllm costs $6,000 [1].' }),
                    sse({ sources: [{ n: 1, title: 'Bizllm', heading: 'Pricing', snippet: 'tiers' }, { n: 2, title: 'Unused', heading: 'x' }] }),
                    sse('[DONE]'),
                ]),
            ),
        );
        render(
            <ChatInterface
                endpoint="/api/chat"
                headers={{ 'x-test': '1' }}
                name="Insurellm Assistant"
                greeting="Hello!"
                placeholder="Ask me"
                labels={{ send: 'Go' }}
                theme={{ primary: 'rgb(1, 2, 3)' }}
            />,
        );
        expect(screen.getByText('Insurellm Assistant')).toBeTruthy();
        expect(screen.getByPlaceholderText('Ask me')).toBeTruthy();
        expect(screen.getByText('Go')).toBeTruthy();
        expect((document.querySelector('.rcu-root') as HTMLElement).style.getPropertyValue('--rcu-primary')).toBe('rgb(1, 2, 3)');

        typeAndSend('How much is Bizllm?');
        await screen.findByText(/Bizllm costs/);
        await waitFor(() => expect(screen.getByText('Sources')).toBeTruthy());
        expect(screen.getByText(/Pricing/)).toBeTruthy();
        expect(screen.queryByText('Unused')).toBeNull(); // only cited sources are listed

        expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json', 'x-test': '1' });
        expect(bodyOf(fetchMock)).toEqual({
            message: 'How much is Bizllm?',
            history: [{ role: 'assistant', content: 'Hello!' }],
        });
    });

    it('limits history with maxHistoryMessages', async () => {
        const fetchMock = mockFetch(
            vi.fn().mockImplementation(() => Promise.resolve(streamResponse([sse({ content: 'ok' }), sse('[DONE]')]))),
        );
        render(<ChatInterface endpoint="/x" greeting="Hi" maxHistoryMessages={2} />);
        typeAndSend('one');
        await waitFor(() => expect(screen.getAllByText('ok')).toHaveLength(1));
        typeAndSend('two');
        await waitFor(() => expect(screen.getAllByText('ok')).toHaveLength(2));
        expect(bodyOf(fetchMock, 1).history).toEqual([
            { role: 'user', content: 'one' },
            { role: 'assistant', content: 'ok' },
        ]);
    });

    it('marks failed replies, leaves them out of history, and retries', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const fetchMock = mockFetch(
            vi
                .fn()
                .mockResolvedValueOnce(new Response('{"error":"down"}', { status: 502 }))
                .mockResolvedValueOnce(streamResponse([sse({ content: 'Works now' }), sse('[DONE]')])),
        );
        render(<ChatInterface endpoint="/x" greeting="" />);
        typeAndSend('hi');
        await screen.findByText('Sorry, something went wrong. Please try again.');

        fireEvent.click(screen.getByText('Retry'));
        await screen.findByText('Works now');
        expect(screen.queryByText(/something went wrong/)).toBeNull();
        expect(bodyOf(fetchMock, 1)).toEqual({ message: 'hi', history: [] });
    });

    it('stops a streaming reply and keeps the partial text', async () => {
        mockFetch(
            vi.fn((_url: string, init: RequestInit) => {
                const body = new ReadableStream<Uint8Array>({
                    start(controller) {
                        controller.enqueue(new TextEncoder().encode(sse({ content: 'Partial' })));
                        init.signal!.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
                    },
                });
                return Promise.resolve(new Response(body));
            }),
        );
        render(<ChatInterface endpoint="/x" />);
        typeAndSend('go');
        await screen.findByText('Partial');
        await act(async () => fireEvent.click(screen.getByText('Stop')));
        await waitFor(() => expect(screen.getByText('Send')).toBeTruthy());
        expect(screen.getByText('Partial')).toBeTruthy();
    });

    it('sends starter prompts and clears the chat', async () => {
        mockFetch(vi.fn().mockResolvedValue(streamResponse([sse({ content: 'Answer' }), sse('[DONE]')])));
        render(<ChatInterface endpoint="/x" greeting="Hi" starterPrompts={['What is X?']} />);
        fireEvent.click(screen.getByText('What is X?'));
        await screen.findByText('Answer');
        expect(screen.queryByText('What is X?', { selector: 'button' })).toBeNull();

        fireEvent.click(screen.getByText('Clear'));
        expect(screen.queryByText('Answer')).toBeNull();
        expect(screen.getByText('Hi')).toBeTruthy();
    });
});
