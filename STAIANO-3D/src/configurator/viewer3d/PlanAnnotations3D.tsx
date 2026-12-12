"use client";
import { Html } from "@react-three/drei";
import styles from "./Viewer3D.module.css";
import type { PlanAnnotation } from "./plan-annotations";
import type { Selection } from "@/schemas/project";

/** Vista ibrida: gli elementi della pianta (quote, codici, portate, pallino) sopra la scena 3D. */
export function PlanAnnotations3D({
  items,
  selectedId,
  interactive,
  onSelect,
}: {
  items: readonly PlanAnnotation[];
  selectedId?: string;
  /** Con uno strumento di modellazione diverso da «Seleziona» i clic restano alla scena. */
  interactive: boolean;
  onSelect: (target: Selection, activate?: boolean) => void;
}) {
  return (
    <>
      {items.map((item) => (
        <Html
          key={`${item.kind}-${item.id}`}
          position={item.at}
          center
          zIndexRange={[6, 0]}
          style={{ pointerEvents: "none" }}
        >
          <button
            type="button"
            tabIndex={interactive ? 0 : -1}
            data-testid={`plan-annotation-${item.kind}`}
            data-annotation-id={item.id}
            aria-pressed={selectedId === item.id}
            className={`${styles.annotation} ${styles[`annotation_${item.kind}`] ?? ""} ${item.use ? styles[`annotation_${item.use}`] : ""}`}
            style={{ pointerEvents: interactive ? "auto" : "none" }}
            onClick={() =>
              onSelect({
                kind: item.kind === "wall" ? "wall" : "device",
                id: item.id,
              })
            }
            onDoubleClick={() =>
              onSelect(
                {
                  kind: item.kind === "wall" ? "wall" : "device",
                  id: item.id,
                },
                true,
              )
            }
          >
            {item.text}
            {item.alert && (
              <i
                data-testid="terminal-needs-update"
                className={styles.annotationDot}
                title={item.alert}
              />
            )}
            {item.lines?.map((line, index) => (
              <small
                key={index}
                data-testid={index === 0 ? "machine-airflow" : undefined}
              >
                {line}
              </small>
            ))}
          </button>
        </Html>
      ))}
    </>
  );
}
