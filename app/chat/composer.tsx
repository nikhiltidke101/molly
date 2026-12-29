"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { ArrowUp, Check, LoaderCircle, Paperclip, X } from "lucide-react";
import { ask } from "./actions";
import s from "./chat.module.css";

function Send({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" aria-label="Send" disabled={disabled || pending} className={s.send}>
      {pending ? <LoaderCircle className="spin" /> : <ArrowUp />}
    </button>
  );
}
type Props = {
  id: string;
  turn: string;
  files: { versionId: string; name: string; version: number }[];
  busy: boolean;
  question: string;
};
export function Composer({ id, turn, files, busy, question }: Props) {
  const router = useRouter();
  const [text, setText] = useState(question);
  const [selection, setSelection] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!busy) return;
    const interval = setInterval(() => router.refresh(), 1800);
    return () => clearInterval(interval);
  }, [busy, router]);
  useEffect(() => {
    document.getElementById("last-turn")?.scrollIntoView({ block: "end" });
  }, [turn, busy]);
  return (
    <form
      action={ask}
      className={s.composer}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <input type="hidden" name="chat" value={id} />
      <input type="hidden" name="turn" value={turn} />
      <textarea
        name="message"
        required
        maxLength={6000}
        ref={area}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Ask Molly"
        placeholder="Ask Molly about your market, reports or goals…"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (text.trim() && !busy) e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <div className={s.bar}>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label="Attach from Store"
        >
          <Paperclip />
        </button>
        {open && (
          <div className={s.picker}>
            <strong>Limit evidence to these files</strong>
            {files.map((f) => (
              <button
                key={f.versionId}
                type="button"
                aria-pressed={selection.includes(f.versionId)}
                onClick={() => {
                  if (selection.includes(f.versionId))
                    setSelection(selection.filter((k) => k !== f.versionId));
                  else if (selection.length < 12) setSelection([...selection, f.versionId]);
                }}
              >
                {f.name} · v{f.version}
                {selection.includes(f.versionId) && <Check />}
              </button>
            ))}
            <Link href="/store">Upload in Store</Link>
          </div>
        )}
        {selection.map((v) => (
          <button type="button" key={v} onClick={() => setSelection(selection.filter((k) => k !== v))}>
            <input type="hidden" name="file" value={v} />
            {files.find((f) => f.versionId === v)?.name}
            <X size={13} />
          </button>
        ))}
        <Send disabled={busy || !text.trim()} />
      </div>
    </form>
  );
}
