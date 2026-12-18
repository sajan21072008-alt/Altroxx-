import React, { useMemo, useState } from 'react';
import {
  Globe,
  Maximize2,
  Minimize2,
  Monitor,
  RotateCw,
  Smartphone,
} from 'lucide-react';
import type { WebsitePreview } from '../types/chat';

interface LiveWebsitePreviewProps {
  preview: WebsitePreview;
}

function getSafeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeMobileHtml(rawHtml?: string): string {
  if (!rawHtml) return '';
  const mobileStyle = `<style id="altroxx-mobile-fit">
*, *::before, *::after { box-sizing: border-box; }
html, body { max-width: 100%; overflow-x: hidden; margin: 0; }
img, svg, video, canvas, iframe { max-width: 100%; }
@media (max-width: 520px) {
  html { font-size: 13px; }
  body { min-height: 100% !important; }
}
</style>`;
  const viewportMeta =
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';

  let html = rawHtml;
  if (!/name=["']viewport["']/i.test(html)) {
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${viewportMeta}`);
    } else if (/<html[^>]*>/i.test(html)) {
      html = html.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${viewportMeta}</head>`);
    } else {
      html = `<!doctype html><html><head>${viewportMeta}</head><body>${html}</body></html>`;
    }
  }
  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `${mobileStyle}\n</head>`);
  } else {
    html = `${mobileStyle}\n${html}`;
  }
  return html;
}

export const LiveWebsitePreview: React.FC<LiveWebsitePreviewProps> = ({
  preview,
}) => {
  const safeUrl = useMemo(() => getSafeHttpUrl(preview.url), [preview.url]);
  const mobileHtml = useMemo(
    () => (preview.kind === 'html' ? normalizeMobileHtml(preview.html) : ''),
    [preview.kind, preview.html]
  );

  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [expanded, setExpanded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const renderViewportBody = (isModal: boolean) => {
    const frameHeightClass = isModal
      ? 'h-full min-h-[320px]'
      : 'h-[min(40dvh,268px)] sm:h-[380px]';

    const widthClass =
      viewport === 'mobile'
        ? 'mx-auto w-[360px] max-w-full border-x border-[#DFE1E5] dark:border-[#1E2329]'
        : 'w-full';

    if (preview.kind === 'html' && mobileHtml) {
      return (
        <div className={`${frameHeightClass} w-full overflow-hidden bg-[#F3F5F9] dark:bg-[#07090B]`}>
          <iframe
            key={reloadKey}
            title={preview.title || 'Live website preview'}
            sandbox="allow-scripts allow-forms"
            srcDoc={mobileHtml}
            className={`block h-full bg-white ${widthClass}`}
          />
        </div>
      );
    }

    if (preview.kind === 'url' && safeUrl) {
      return (
        <div className={`${frameHeightClass} relative w-full overflow-hidden bg-[#F3F5F9] dark:bg-[#07090B]`}>
          <iframe
            key={reloadKey}
            title={preview.title || safeUrl}
            sandbox="allow-scripts allow-same-origin allow-forms"
            referrerPolicy="no-referrer"
            src={safeUrl}
            className={`block h-full bg-white ${widthClass}`}
          />
        </div>
      );
    }

    return (
      <div
        className={`${frameHeightClass} flex items-center justify-center bg-[#F9FAFB] text-xs text-[#6B6E75] dark:bg-[#090B0E] dark:text-[#8E97A2]`}
      >
        Preview unavailable for this item.
      </div>
    );
  };

  const renderToolbar = (isModal: boolean) => (
    <div className="flex items-center justify-between gap-2 border-b border-[#DFE1E5] bg-[#F9FAFB] px-3 py-1.5 sm:py-2 dark:border-[#1B1F25] dark:bg-[#0B0D0F]">
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <Globe className="h-3.5 w-3.5 shrink-0 text-[#0076F2] dark:text-[#CEFF00]" />
        <span className="truncate font-medium text-[#171717] dark:text-white">
          {preview.title || 'Live Website'}
        </span>
        {safeUrl && (
          <>
            <span aria-hidden="true" className="hidden text-[#83868C] dark:text-[#4B5560] sm:inline">
              ·
            </span>
            <span className="hidden max-w-[200px] truncate text-[#6B6E75] dark:text-[#7E8894] sm:inline">
              {safeUrl.replace(/^https?:\/\//i, '')}
            </span>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <div className="hidden sm:flex items-center rounded-md border border-[#DFE1E5] bg-[#FFFFFF] p-0.5 dark:border-[#1E2329] dark:bg-[#080A0C]">
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            aria-label="Desktop viewport"
            className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
              viewport === 'desktop'
                ? 'bg-[#0076F2]/10 text-[#0076F2] dark:bg-[#171D12] dark:text-[#CEFF00]'
                : 'text-[#6B6E75] hover:text-[#171717] dark:text-[#8E97A2] dark:hover:text-white'
            }`}
          >
            <Monitor className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            aria-label="Mobile viewport"
            className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
              viewport === 'mobile'
                ? 'bg-[#0076F2]/10 text-[#0076F2] dark:bg-[#171D12] dark:text-[#CEFF00]'
                : 'text-[#6B6E75] hover:text-[#171717] dark:text-[#8E97A2] dark:hover:text-white'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          aria-label="Reload live website"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#DFE1E5] bg-[#FFFFFF] text-[#6B6E75] transition-colors hover:bg-[#F3F5F9] hover:text-[#171717] dark:border-[#1E2329] dark:bg-[#080A0C] dark:text-[#9CA5B0] dark:hover:border-[#CEFF00]/45 dark:hover:bg-[#080A0C] dark:hover:text-white"
        >
          <RotateCw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={isModal ? 'Exit expanded view' : 'Expand live website'}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#DFE1E5] bg-[#FFFFFF] text-[#6B6E75] transition-colors hover:bg-[#F3F5F9] hover:text-[#171717] dark:border-[#1E2329] dark:bg-[#080A0C] dark:text-[#9CA5B0] dark:hover:border-[#CEFF00]/45 dark:hover:bg-[#080A0C] dark:hover:text-white"
        >
          {isModal ? (
            <Minimize2 className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <div className="mt-2.5 w-full max-w-full overflow-hidden rounded-xl border border-[#DFE1E5] bg-[#FFFFFF] shadow-2xs dark:border-[#1B1F25] dark:bg-[#0B0D0F] dark:shadow-none">
        {renderToolbar(false)}
        {renderViewportBody(false)}
      </div>

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={preview.title || 'Live website viewer'}
          className="fixed inset-0 z-50 flex flex-col bg-[#F9FAFB]/95 p-2.5 sm:p-5 dark:bg-[#060708]/95"
        >
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#DFE1E5] bg-[#FFFFFF] shadow-2xl dark:border-[#22272D] dark:bg-[#0B0D0F]">
            {renderToolbar(true)}
            <div className="min-h-0 flex-1">{renderViewportBody(true)}</div>
          </div>
        </div>
      )}
    </>
  );
};
