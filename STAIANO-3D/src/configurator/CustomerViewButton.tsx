"use client";
import { useEffect, useRef } from "react";
import { Monitor } from "@phosphor-icons/react";
import { useProjectStore } from "@/stores/project-store";
import { useCustomerCamera } from "./viewer3d/customer-camera";

import {
  customerViewSchema,
  customerViewValues,
  useCustomerView,
} from "./viewer3d/customer-view-state";

export function CustomerViewButton() {
  const connection = useRef<{
    window: Window | null;
    close: () => void;
  } | null>(null);
  useEffect(() => () => connection.current?.close(), []);
  return (
    <button
      className="bottone piccolo tenue"
      aria-label="Apri vista cliente"
      title="Apri una finestra separata da spostare sulla TV collegata al PC"
      onClick={() => {
        if (
          connection.current?.window &&
          !connection.current.window.closed
        ) {
          connection.current.window.focus();
          return;
        }
        connection.current?.close();
        const token = crypto.randomUUID();
        const channel = new BroadcastChannel(`staiano-customer-${token}`);
        // `noopener` puo restituire null anche con la finestra aperta: il
        // BroadcastChannel non dipende dall'opener, quindi si prosegue
        // senza maniglia (niente focus/controllo chiusura in quel caso).
        const customer = window.open(
          `/cliente#${token}`,
          "_blank",
          "popup,width=1280,height=800,noopener",
        );
        const send = () => {
          const { project, activeFloorId, revision } =
            useProjectStore.getState();
          // No source drawings or attachments are needed by the client model.
          channel.postMessage({
            type: "snapshot",
            project: project
              ? {
                  ...project,
                  attachments: [],
                  floors: project.floors.map((floor) => ({
                    ...floor,
                    background: null,
                    importAnalysis: null,
                  })),
                }
              : null,
            activeFloorId,
            revision,
          });
        };
        channel.onmessage = (event) => {
          if (event.data?.type === "ready") {
            send();
            sendCamera();
            sendView();
          }
          if (event.data?.type === "view") {
            const view = customerViewSchema.safeParse(event.data.view);
            if (view.success) useCustomerView.setState(view.data);
          }
        };
        const sendView = () =>
          channel.postMessage({ type: "view", view: customerViewValues() });
        const unsubscribeView = useCustomerView.subscribe(sendView);
        const sendCamera = () => {
          const { camera } = useCustomerCamera.getState();
          if (camera) channel.postMessage({ type: "camera", camera });
        };
        const unsubscribeCamera = useCustomerCamera.subscribe(sendCamera);
        const unsubscribe = useProjectStore.subscribe((state, previous) => {
          if (
            state.project !== previous.project ||
            state.activeFloorId !== previous.activeFloorId
          )
            send();
        });
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          unsubscribe();
          unsubscribeCamera();
          unsubscribeView();
          channel.postMessage({ type: "closed" });
          channel.close();
          window.removeEventListener("pagehide", close);
          clearInterval(poll);
        };
        const poll = customer
          ? window.setInterval(() => {
              if (customer?.closed) {
                close();
                connection.current = null;
              }
            }, 1000)
          : 0;
        window.addEventListener("pagehide", close, { once: true });
        connection.current = { window: customer, close };
      }}
    >
      <Monitor aria-hidden="true" />{" "}
      <span className="etichetta-cliente">Apri vista cliente</span>
    </button>
  );
}
