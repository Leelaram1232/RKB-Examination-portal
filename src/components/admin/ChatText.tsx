import { Fragment } from 'react';
import { MathRenderer } from '@/components/exam/MathRenderer';

/** A chat message: "File: name", maths, **bold**, "- " lists and line breaks. */
export function ChatText({ text }: { text: string }) {
  return (
    <div className="space-y-1 break-words">
      {text.replace(/\r/g, '').split('\n').map((raw, i) => {
        // A file name is not maths: JEE_Main has no small letters under it.
        if (raw.startsWith('File: ')) return <div key={i} className="font-medium">{raw}</div>;
        const bullet = /^\s*[-*•]\s+/.test(raw);
        const line = raw.replace(/^\s*(?:[-*•]|#{1,6})\s+/, '');
        if (!line.trim()) return <div key={i} className="h-1" />;
        const parts = line.split(/\*\*(.+?)\*\*/g).map((p, k) => (k % 2 ? <strong key={k}><MathRenderer content={p} /></strong> : <Fragment key={k}><MathRenderer content={p} /></Fragment>));
        return bullet ? <div key={i} className="flex gap-2"><span aria-hidden>•</span><div className="min-w-0">{parts}</div></div> : <div key={i}>{parts}</div>;
      })}
    </div>
  );
}
