import Markdown, { type Components, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatSource } from './types';

export type PluggableList = NonNullable<Options['remarkPlugins']>;

// react-markdown does not render raw HTML, so model or document text can't inject markup into the page.
export const defaultMarkdownComponents: Components = {
    h1: ({ children }) => <p className="rcu-md-heading">{children}</p>,
    h2: ({ children }) => <p className="rcu-md-heading">{children}</p>,
    h3: ({ children }) => <p className="rcu-md-heading">{children}</p>,
    h4: ({ children }) => <p className="rcu-md-heading">{children}</p>,
    pre: ({ children }) => <pre className="rcu-md-pre">{children}</pre>,
    // Citations are rewritten into "#cite-n" links (see citationsToLinks) and shown as small markers.
    a: ({ href, children }) =>
        href?.startsWith('#cite-') ? (
            <sup className="rcu-cite">[{children}]</sup>
        ) : (
            <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
            </a>
        ),
};

const CITATION = /\[(\d+)\]/g;

/** Turn "[n]" markers into "#cite-n" links so they render as citation markers. */
export const citationsToLinks = (text: string) => text.replace(CITATION, '[$1](#cite-$1)');

/** Citation numbers a reply uses. */
export const citedNumbers = (text: string) => new Set([...text.matchAll(CITATION)].map((m) => Number(m[1])));

export interface MarkdownProps {
    text: string;
    citations?: boolean;
    components?: Components;
    remarkPlugins?: PluggableList;
}

export function ChatMarkdown({ text, citations = false, components, remarkPlugins = [] }: MarkdownProps) {
    return (
        <div className="rcu-md">
            <Markdown
                remarkPlugins={[remarkGfm, ...remarkPlugins]}
                components={{ ...defaultMarkdownComponents, ...components }}
            >
                {citations ? citationsToLinks(text) : text}
            </Markdown>
        </div>
    );
}

export interface SourceListProps {
    text: string;
    sources: ChatSource[];
    /** "cited": only the sources the reply cites (default). "all": every source returned. */
    display?: 'cited' | 'all';
    label?: string;
    components?: Components;
}

/** The sources behind a reply, in citation-number order. */
export function SourceList({ text, sources, display = 'cited', label = 'Sources', components }: SourceListProps) {
    const cited = citedNumbers(text);
    const shown = sources.filter((s) => display === 'all' || cited.has(s.n)).sort((a, b) => a.n - b.n);
    if (shown.length === 0) return null;
    return (
        <div className="rcu-sources">
            <div className="rcu-sources-label">{label}</div>
            {shown.map((s) => (
                <details key={s.n} className="rcu-source">
                    <summary>
                        <span className="rcu-source-n">[{s.n}]</span>{' '}
                        {s.url ? (
                            <a href={s.url} target="_blank" rel="noopener noreferrer">
                                {s.title ?? s.doc_path ?? 'Source'}
                            </a>
                        ) : (
                            s.title ?? s.doc_path ?? 'Source'
                        )}
                        {s.heading && <span className="rcu-source-heading"> › {s.heading}</span>}
                    </summary>
                    {s.snippet && (
                        <div className="rcu-source-snippet">
                            <ChatMarkdown text={`${s.snippet}…`} components={components} />
                        </div>
                    )}
                </details>
            ))}
        </div>
    );
}
