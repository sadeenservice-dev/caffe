import React, { useState } from 'react';
import { PORTFOLIO_CONFIG } from '../domain/config';

export interface CodeBlockProps {
  code: string;
  file: string;
  startLine: number;
  endLine: number;
  language?: string;
}

const KEYWORDS = new Set([
  'export',
  'const',
  'let',
  'function',
  'return',
  'if',
  'else',
  'for',
  'of',
  'in',
  'import',
  'from',
  'type',
  'interface',
  'async',
  'await',
  'true',
  'false',
  'null',
  'undefined',
  'new',
  'boolean',
  'number',
  'string',
]);

function highlightLineTokens(line: string): React.ReactNode[] {
  const parts = line.split(
    /(\/\/.*$|\/\*.*?\*\/|'(?:\\.|[^'])*'|"(?:\\.|[^"])*"|\b[A-Za-z_][A-Za-z0-9_]*\b|\b\d+(?:\.\d+)?\b)/g
  );

  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('//') || part.startsWith('/*')) {
      return (
        <span key={idx} className="text-[var(--muted)] italic">
          {part}
        </span>
      );
    }
    if (part.startsWith("'") || part.startsWith('"')) {
      return (
        <span key={idx} className="text-[var(--brand)]">
          {part}
        </span>
      );
    }
    if (/^\d+(?:\.\d+)?$/.test(part)) {
      return (
        <span key={idx} className="text-[var(--caramel)]">
          {part}
        </span>
      );
    }
    if (KEYWORDS.has(part)) {
      return (
        <span key={idx} className="text-[var(--caramel)] font-medium">
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export const CodeBlock: React.FC<CodeBlockProps> = ({
  code,
  file,
  startLine,
  endLine,
}) => {
  const [copied, setCopied] = useState(false);
  const lines = code.split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures silently
    }
  };

  const repoHref = PORTFOLIO_CONFIG.repoUrl
    ? `${PORTFOLIO_CONFIG.repoUrl.replace(/\/$/, '')}/blob/main/${file}#L${startLine}-L${endLine}`
    : null;

  return (
    <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--line)] overflow-hidden">
      <div className="px-4 py-2.5 bg-[var(--surface-2)]/70 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span className="font-mono text-[var(--ink-2)] truncate">
          {file} · L{startLine}–L{endLine}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {repoHref && (
            <a
              href={repoHref}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--brand)] hover:underline font-medium"
            >
              Open in repo ↗
            </a>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1 rounded-full bg-[var(--raised)] text-[var(--ink)] hover:bg-[var(--brand-soft)] font-medium cursor-pointer transition-colors"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      <pre className="p-3.5 overflow-x-auto font-mono text-[12px] leading-[1.6] text-[var(--ink)] m-0">
        <code>
          {lines.map((line, i) => (
            <div key={i} className="flex gap-3">
              <span className="select-none text-[var(--muted)] w-6 text-right shrink-0 tabular-nums">
                {startLine + i}
              </span>
              <span className="whitespace-pre">{highlightLineTokens(line)}</span>
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
};
