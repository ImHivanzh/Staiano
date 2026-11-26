import { beforeEach, expect, it } from "vitest";
import {
  forgetViewerCameraPose,
  rememberViewerCameraPose,
  viewerCameraPoseSchema,
  viewerCameraPose,
} from "./viewer-camera-state";

beforeEach(() => forgetViewerCameraPose());

it("restituisce la vista solo per la richiesta di inquadratura da cui è stata salvata", () => {
  const pose = viewerCameraPoseSchema.parse({
    key: "progetto|piano|false||1680|1050",
    position: [4.5, 3.25, 6.75],
    target: [2, 1.2, 3],
    fov: 38,
  });
  rememberViewerCameraPose(pose);
  expect(viewerCameraPose(pose.key)).toEqual(pose);
  // Un'altra stanza selezionata, un altro piano o un'altra finestra rifanno l'inquadratura.
  expect(viewerCameraPose("progetto|piano|false|stanza|1680|1050")).toBeNull();
  expect(viewerCameraPose("progetto|altro-piano|false||1680|1050")).toBeNull();
  expect(viewerCameraPose("altro-progetto|piano|false||1680|1050")).toBeNull();
});

it("dimentica la vista quando la scena chiede un'inquadratura nuova", () => {
  rememberViewerCameraPose({
    key: "a",
    position: [1, 2, 3],
    target: [0, 0, 0],
    fov: 38,
  });
  forgetViewerCameraPose();
  expect(viewerCameraPose("a")).toBeNull();
});

it("tiene l'ultima vista salvata, non la prima", () => {
  for (const x of [1, 2, 3])
    rememberViewerCameraPose({
      key: "stessa",
      position: [x, 0, 0],
      target: [0, 0, 0],
      fov: 38,
    });
  expect(viewerCameraPose("stessa")?.position).toEqual([3, 0, 0]);
});
