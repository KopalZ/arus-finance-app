import type { ReactNode } from "react";

/**
 * Renders **bold** inline segments safely without dangerouslySetInnerHTML.
 */
function renderInlineBold(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

interface AiMessageContentProps {
  text: string;
}

/**
 * Minimal, XSS-safe formatter for paragraphs, bullet points, and bold text
 * returned by the AI Financial Advisor.
 */
export function AiMessageContent({ text }: AiMessageContentProps) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = (blockKey: string) => {
    if (bulletBuffer.length === 0) return;
    const items = bulletBuffer;
    bulletBuffer = [];
    blocks.push(
      <ul key={blockKey} className="list-disc space-y-1 pl-4 text-sm leading-relaxed">
        {items.map((item, idx) => (
          <li key={`${blockKey}-li-${idx}`}>{renderInlineBold(item, `${blockKey}-${idx}`)}</li>
        ))}
      </ul>
    );
  };

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushBullets(`ul-${index}`);
      return;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      bulletBuffer.push(trimmed.replace(/^[-*•]\s+/, ""));
      return;
    }

    flushBullets(`ul-${index}`);
    blocks.push(
      <p key={`p-${index}`} className="text-sm leading-relaxed">
        {renderInlineBold(trimmed, `p-${index}`)}
      </p>
    );
  });

  flushBullets("ul-final");

  return <div className="space-y-2">{blocks}</div>;
}
