import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatSource } from './types';

// react-markdown does not render raw HTML, so model or document text can't inject markup into the page.
const components: Components = {
    h1: ({ children }) => <p className="rcu-md-heading">{children}</p>,
    h2: ({ children }) => <p className="rcu-md-heading">{children}</p>,
    h3: ({ children }) => <p className="rcu-md-heading">{children}</p>,
    h4: ({ children }) => <p className="rcu-md-heading">{children}</p>,
    pre: ({ children }) => <pre className="rcu-md-pre">{children}</pre>,
    // Citations are rewritten into "#cite-n" links (see ChatMarkdown) and shown as small markers.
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

/** A reply or passage as markdown; with `citations`, [n] markers become small superscripts. */
export function ChatMarkdown({ text, citations = false }: { text: string; citations?: boolean }) {
    return (
        <div className="rcu-md">
            <Markdown remarkPlugins={[remarkGfm]} components={components}>
                {citations ? text.replace(CITATION, '[$1](#cite-$1)') : text}
            </Markdown>
        </div>
    );
}

/** The sources a reply actually cites, in citation-number order (none for "I don't know" replies). */
export function SourceList({ text, sources, label }: { text: string; sources: ChatSource[]; label: string }) {
    const cited = new Set([...text.matchAll(CITATION)].map((m) => Number(m[1])));
    const shown = sources.filter((s) => cited.has(s.n)).sort((a, b) => a.n - b.n);
    if (shown.length === 0) return null;
    return (
        <div className="rcu-sources">
            <div className="rcu-sources-label">{label}</div>
            {shown.map((s) => (
                <details key={s.n} className="rcu-source">
                    <summary>
                        <span className="rcu-source-n">[{s.n}]</span> {s.title ?? s.doc_path ?? 'Source'}
                        {s.heading && <span className="rcu-source-heading"> › {s.heading}</span>}
                    </summary>
                    {s.snippet && (
                        <div className="rcu-source-snippet">
                            <ChatMarkdown text={`${s.snippet}…`} />
                        </div>
                    )}
                </details>
            ))}
        </div>
    );
}
