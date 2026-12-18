import React, { memo, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

interface MarkdownMessageProps {
  content: string;
  compact?: boolean;
  streaming?: boolean;
}

interface CodeBlockProps {
  language?: string;
  code: string;
}

const REMARK_PLUGINS = [remarkGfm];
const SAFE_URL_RE = /^(https?:\/\/|mailto:|#[^\r\n]*$|\/(?!\/))/i;

function safeUrlTransform(url: string): string {
  const trimmed = url.trim().replace(/[\u0000-\u001F\u007F]/g, '');
  if (!trimmed) return '';
  if (SAFE_URL_RE.test(trimmed)) return trimmed;
  return '';
}

const CodeBlock: React.FC<CodeBlockProps> = memo(({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="my-3 w-full max-w-full min-w-0 overflow-hidden rounded-lg border border-[#DFE1E5] bg-[#FFFFFF] shadow-2xs dark:border-[#22272D] dark:bg-[#0C0F12] dark:shadow-none">
      <div className="flex items-center justify-between gap-2 border-b border-[#DFE1E5] bg-[#F9FAFB] px-3.5 py-2 dark:border-[#1D2228] dark:bg-[#12161A]">
        <span className="truncate font-mono text-xs text-[#6B6E75] dark:text-[#8E97A2]">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[#4A4D54] transition-colors hover:bg-[#0076F2]/10 hover:text-[#0076F2] dark:text-[#C2CAD3] dark:hover:bg-[#1E242B] dark:hover:text-[#CEFF00]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
              <span className="text-[#0076F2] dark:text-[#CEFF00]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="w-full max-w-full overflow-x-auto p-3.5 font-mono text-[12.5px] leading-relaxed text-[#171717] sm:text-[13px] dark:text-[#E6EAEE]">
        <code>{code}</code>
      </pre>
    </div>
  );
});

CodeBlock.displayName = 'CodeBlock';

const MARKDOWN_COMPONENTS: Components = {
  code({ className, children, ...props }) {
    const match = /language-(\w+)/.exec(className || '');
    const text = String(children).replace(/\n$/, '');
    const isMultiline = text.includes('\n') || Boolean(match);

    if (isMultiline) {
      return <CodeBlock language={match?.[1]} code={text} />;
    }

    return (
      <code
        className="rounded bg-[#0076F2]/10 px-1.5 py-0.5 font-mono text-[12.5px] text-[#0076F2] break-words sm:text-[13px] dark:bg-[#171B20] dark:text-[#CEFF00]"
        {...props}
      >
        {children}
      </code>
    );
  },
  pre({ children }) {
    return <>{children}</>;
  },
  table({ children }) {
    return (
      <div className="my-3 w-full max-w-full overflow-x-auto rounded-lg border border-[#DFE1E5] dark:border-[#22272D]">
        <table>{children}</table>
      </div>
    );
  },
  a({ href, children, ...props }) {
    if (!href) {
      return <span className="text-[#0076F2] dark:text-[#CEFF00]">{children}</span>;
    }
    const isLocalDownload = href.startsWith('/api/android/apk/');
    if (isLocalDownload) {
      return (
        <a href={href} download {...props}>
          {children}
        </a>
      );
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        {...props}
      >
        {children}
      </a>
    );
  },
};

export const MarkdownMessage: React.FC<MarkdownMessageProps> = memo(
  ({ content, compact = false, streaming = false }) => {
    return (
      <div
        className={
          compact
            ? 'altroxx-prose w-full max-w-full min-w-0 text-xs leading-relaxed text-[#6B6E75] [&_p]:my-1.5 [&_strong]:text-[#171717] [&_ul]:my-1.5 [&_ol]:my-1.5 dark:text-[#9CA5B0] dark:[&_strong]:text-[#D6DCE2]'
            : `altroxx-prose w-full max-w-full min-w-0${streaming ? ' altroxx-prose-streaming' : ''}`
        }
      >
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          urlTransform={safeUrlTransform}
          components={MARKDOWN_COMPONENTS}
        >
          {content}
        </ReactMarkdown>
        {streaming && (
          <span aria-label="Streaming response" className="altroxx-caret" />
        )}
      </div>
    );
  }
);

MarkdownMessage.displayName = 'MarkdownMessage';
