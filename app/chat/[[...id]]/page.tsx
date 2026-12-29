import { io } from "next/cache";
import { randomUUID } from "node:crypto";
import { Children, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import Markdown from "react-markdown";
import { Bookmark, ChevronDown, CheckCircle2, FileText, LoaderCircle, ArrowUpRight } from "lucide-react";
import { requireOwner } from "@/lib/owner";
import { conversation, pending, type Turn } from "@/lib/conversations";
import { listSummaries } from "@/lib/store";
import { MollyFace } from "@/app/workspace";
import { CitationButton } from "@/app/store/citation";
import { Composer } from "../composer";
import { save } from "../actions";
import s from "../chat.module.css";

export const metadata = { title: "Chat" };
function Answer({ turn }: { turn: Turn }) {
  function cited(children: ReactNode) {
    return Children.map(children, (c) =>
      typeof c === "string"
        ? c.split(/(\[\d+\])/).map((part, i) => {
            const source = i % 2 && turn.sources[Number(part.slice(1, -1)) - 1];
            return source ? (
              <CitationButton citation={source} key={i}>
                {part}
              </CitationButton>
            ) : (
              part
            );
          })
        : c,
    );
  }
  return (
    <div className={s.answer}>
      <Markdown
        skipHtml
        disallowedElements={["img"]}
        components={{
          p: ({ children }) => <p>{cited(children)}</p>,
          li: ({ children }) => <li>{cited(children)}</li>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {turn.answer}
      </Markdown>
    </div>
  );
}

export default async function ChatPage({
  params,
  searchParams,
}: {
  params: Promise<{ id?: string[] }>;
  searchParams: Promise<{ q?: string }>;
}) {
  await io();
  await requireOwner();
  const { id } = await params;
  const q = (await searchParams).q;
  const chat = id?.length === 1 ? await conversation(id[0]) : undefined;
  if (id && !chat) notFound();
  const files = await listSummaries();
  const turns = chat?.turns ?? [];
  const last = turns.at(-1);
  const busy = !!last && pending(last);
  const key = chat?.id ?? randomUUID();
  return (
    <div className={s.chat}>
      <div className={s.title}>{chat?.title ?? "New chat"}</div>
      <div className={s.scroll}>
        <div className={s.thread}>
          {!turns.length && (
            <div className={s.welcome}>
              <MollyFace size={62} />
              <h1>What should we look into?</h1>
              <p>Ask about the competition, explore your Store or plan your next move.</p>
              <div>
                {[
                  "What did competitors release in the last 24 hours?",
                  "Which content opportunities should we prioritize?",
                  "What should I work on next?",
                ].map((question) => (
                  <Link key={question} href={"/chat?q=" + encodeURIComponent(question)}>
                    {question}
                    <ArrowUpRight />
                  </Link>
                ))}
              </div>
            </div>
          )}
          {turns.map((t) => (
            <section className={s.turn} key={t.id}>
              <div className={s.question}>
                {t.question}
                {t.files.map((v) => (
                  <Link key={v} href={"/store/" + v}>
                    <FileText /> {files.find((f) => f.versionId === v)?.name ?? "Attached version"}
                  </Link>
                ))}
              </div>
              <MollyFace size={28} />
              <details className={s.progress} open={pending(t)}>
                <summary>
                  {pending(t) && <LoaderCircle className="spin" />}
                  <strong>Molly</strong>{" "}
                  {pending(t) ? "is working…" : t.answer ? "· " + t.steps.length + " steps" : "· Interrupted"}{" "}
                  <ChevronDown />
                </summary>
                {t.steps.map((step, i) => (
                  <div key={i}>
                    <CheckCircle2 />
                    {step}
                  </div>
                ))}
              </details>
              {t.answer ? (
                <>
                  <Answer turn={t} />
                  <div className={s.actions}>
                    {t.saved ? (
                      <Link href={"/store/" + t.saved}>
                        <Bookmark />
                        View saved reply
                      </Link>
                    ) : (
                      <form action={save.bind(null, key, t.id)}>
                        <button>
                          <Bookmark />
                          Save to Store
                        </button>
                      </form>
                    )}
                    {t.sources.map((source, i) => (
                      <CitationButton key={i} citation={source}>
                        [{i + 1}] {source.locator}
                      </CitationButton>
                    ))}
                  </div>
                </>
              ) : (
                !pending(t) && (
                  <p role="alert">
                    {t.error ?? "Reply interrupted."}{" "}
                    <Link href={"/chat/" + key + "?q=" + encodeURIComponent(t.question)}>Try again</Link>
                  </p>
                )
              )}
            </section>
          ))}
          <div id="last-turn" />
        </div>
      </div>
      <div className={s.footer}>
        <Composer
          key={(last?.id ?? key) + (q ?? "")}
          id={key}
          turn={randomUUID()}
          busy={busy}
          question={typeof q === "string" ? q : ""}
          files={files.map(({ name, versionId, version }) => ({ name, versionId, version }))}
        />
        <small>Molly asks before running a specialist or changing your tasks.</small>
      </div>
    </div>
  );
}
