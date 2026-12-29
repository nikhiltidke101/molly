import { Bot, Check, Circle, Clock3, FileText, LoaderCircle, Minus, TriangleAlert, X } from "lucide-react";
import type { WorkflowNode } from "./workflow-model";
import styles from "./workflow-graph.module.css";

const icons = { Trigger: Clock3, Agent: Bot, Output: FileText };

const statuses = {
  success: { icon: Check, label: "Completed" },
  warning: { icon: TriangleAlert, label: "Partial coverage" },
  error: { icon: X, label: "Failed" },
  skipped: { icon: Minus, label: "Skipped" },
  running: { icon: LoaderCircle, label: "Running" },
  idle: { icon: Circle, label: "Not run" },
};

type GraphProps = {
  nodes: WorkflowNode[];
  selected?: string;
  onSelect: (id: string) => void;
};

export function WorkflowGraph({ nodes, selected, onSelect }: GraphProps) {
  return (
    <div className={styles.canvas} role="group" aria-label="Blueprint workflow">
      <ol className={styles.board}>
        {nodes.map((node, index) => {
          const Icon = icons[node.stage];
          const { icon: StatusIcon, label } = statuses[node.status];
          return (
            <li key={node.id} className={styles.node} data-stage={node.stage} data-status={node.status}>
              {index > 0 && (
                <span className={styles.connection} aria-hidden="true">
                  {node.edge && <span>{node.edge}</span>}
                </span>
              )}
              <button
                className={styles.card}
                type="button"
                aria-pressed={selected === node.id}
                onClick={() => onSelect(node.id)}
              >
                <span className={styles.stage}>{node.stage}</span>
                <span className={styles.heading}>
                  <span className={styles.icon}>
                    <Icon aria-hidden="true" />
                  </span>
                  <span className={styles.name}>
                    <strong>{node.title}</strong>
                    <span>{node.kind}</span>
                  </span>
                  <span className={styles.status} title={label} role="img" aria-label={label}>
                    <StatusIcon aria-hidden="true" />
                  </span>
                </span>
                <span className={styles.description}>{node.description}</span>
                <span className={styles.stats}>{node.stats}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
