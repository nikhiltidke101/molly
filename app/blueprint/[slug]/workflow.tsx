"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowUpRight, ChevronDown, History, Maximize2, Minimize2, Timer, X } from "lucide-react";
import { WorkflowGraph } from "./workflow-graph";
import type { WorkflowNode } from "./workflow-model";
import styles from "./workflow.module.css";

type Props = {
  nodes: WorkflowNode[];
  agentDetails: Record<string, ReactNode>;
  slug: string;
  options: { id: string; label: string }[];
  current?: { id: string; status: string; elapsed?: string; href: string };
};

export function WorkflowView({ nodes, agentDetails, slug, options, current }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, select] = useState<string>();
  const [expanded, expand] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const inspector = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const active = nodes.find((node) => node.id === selected);

  useEffect(() => {
    if (expanded) modal.current?.showModal();
  }, [expanded]);

  useEffect(() => {
    if (selected) inspector.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useEffect(() => {
    if (current?.status !== "Running") return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [current?.status, router]);

  function changeRun(value: string) {
    select(undefined);
    const query = value === options[0]?.id ? "" : "?run=" + encodeURIComponent(value);
    startTransition(() => router.replace("/blueprint/" + slug + query, { scroll: false }));
  }

  const content = (
    <section className={styles.panel} aria-label="Blueprint visualization" aria-busy={pending}>
      <div className={styles.toolbar}>
        <div className={styles.context}>
          {options.length ? (
            <label className={styles.picker}>
              <History aria-hidden="true" />
              <select
                aria-label="Run shown in workflow"
                value={current?.id ?? "plan"}
                onChange={(e) => changeRun(e.target.value)}
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
                <option value="plan">Blueprint only</option>
              </select>
              <ChevronDown aria-hidden="true" />
            </label>
          ) : (
            <span>Blueprint only</span>
          )}
          {current && (
            <div className={styles.metrics}>
              <span className={styles.status} data-status={current.status}>
                {current.status}
              </span>
              {current.elapsed && (
                <span>
                  <Timer aria-hidden="true" /> {current.elapsed}
                </span>
              )}
            </div>
          )}
        </div>
        <div className={styles.actions}>
          {current && (
            <Link href={current.href}>
              View trace <ArrowUpRight />
            </Link>
          )}
          <button
            type="button"
            ref={toggle}
            aria-label={expanded ? "Exit expanded view" : "Expand workflow"}
            title={expanded ? "Exit expanded view" : "Expand workflow"}
            onClick={() => (expanded ? modal.current?.close() : expand(true))}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      <WorkflowGraph
        nodes={nodes}
        selected={selected}
        onSelect={(id) => select(id === selected ? undefined : id)}
      />
      {active && (
        <div
          ref={inspector}
          className={styles.inspector}
          role="region"
          aria-label="Step details"
          aria-live="polite"
        >
          <div>
            <strong>{active.title}</strong>
            <p>{active.detail}</p>
          </div>
          {active.href && (
            <Link href={active.href} onClick={() => modal.current?.close()}>
              {active.action} <ArrowUpRight />
            </Link>
          )}
          <button
            type="button"
            aria-label="Close step details"
            onClick={() => {
              inspector.current
                ?.closest("section")
                ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
                ?.focus();
              select(undefined);
            }}
          >
            <X />
          </button>
        </div>
      )}
      {active?.stage === "Agent" && agentDetails[active.kind]}
    </section>
  );

  return expanded ? (
    <dialog
      ref={modal}
      className={styles.modal}
      aria-label="Expanded workflow"
      onClose={() => {
        expand(false);
        requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }));
      }}
    >
      {content}
    </dialog>
  ) : (
    content
  );
}
