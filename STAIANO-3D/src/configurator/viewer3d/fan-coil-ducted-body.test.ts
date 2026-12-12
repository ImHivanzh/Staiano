import { expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { applyFanCoil } from "@/domain/fan-coils/apply";
import { FanCoilMeshes } from "./FanCoilMeshes";
import { DuctedMachineBody, ductedMachineModelUrl } from "./DuctedMachineBody";
import GreeDuctedBody from "./GreeDuctedBody";
import { airMachineDimensions } from "@/domain/fan-coils/air";

/** Stesso item che FanCoilDuctedBody passa a DuctedMachineBody in posa canalizzata. */
function placedItem(productId: string, mounting: "wall" | "ceiling") {
  let project = createProject();
  project = addRectangle(project, project.floors[0].id, {
    width: 8,
    length: 6,
    height: 2.7,
    name: "Sala",
  });
  project.rooms[0].ceilingHeightM = 2.2;
  project = applyFanCoil(project, project.rooms[0].id, productId, { mounting });
  const unit = project.fanCoils![0];
  return { ...unit, ...airMachineDimensions(unit) };
}

it.each([
  ["aermec-fcz200po", "wall"],
  ["aermec-fcz200po", "ceiling"],
  ["aermec-fcz100pr", "wall"],
  ["aermec-fcz100pr", "ceiling"],
  ["aermec-fcz200por", "wall"],
  ["aermec-fcz200por", "ceiling"],
  ["aermec-fcz100ppc", "wall"],
  ["aermec-fcz100ppc", "ceiling"],
] as const)(
  "uses the ducted body for %s on %s",
  (productId, mounting) => {
    let project = createProject();
    project = addRectangle(project, project.floors[0].id, {
      width: 8,
      length: 6,
      height: 2.7,
      name: "Sala",
    });
    project.rooms[0].ceilingHeightM = 2.2;
    project = applyFanCoil(project, project.rooms[0].id, productId, {
      mounting,
    });
    const unit = project.fanCoils![0];
    const scene = FanCoilMeshes({
      project,
      activeFloorId: unit.floorId,
      selection: [],
      onSelect: () => {},
    });
    const device = scene.props.children[0];
    const wrapper = device.props.children.type(device.props.children.props);
    const body = wrapper.props.children;
    expect(body.type).toBe(DuctedMachineBody);
    // A soffitto il gruppo nudo resta disteso: l'altezza di catalogo è verticale.
    expect(body.props.item).toMatchObject({
      widthMm: unit.widthMm,
      heightMm: unit.heightMm,
      depthMm: unit.depthMm,
    });
    expect(wrapper.props.rotation).toEqual(
      mounting === "ceiling" ? [-Math.PI / 2, 0, 0] : [0, 0, 0],
    );
  },
);

// Regressione: gli id aermec-fcz stanno nel catalogo ventilconvettori; risolverli
// in hvac.json dava prodotto null e il GLB bare non veniva mai caricato (default Gree).
it.each([
  ["aermec-fcz200po", "wall", "/models/hvac/aermec-fcz-bare-realistic-453.glb"],
  ["aermec-fcz100pr", "wall", "/models/hvac/aermec-fcz-bare-right-realistic-453.glb"],
  ["aermec-fcz100pr", "ceiling", "/models/hvac/aermec-fcz-bare-right-realistic-453.glb"],
  ["aermec-fcz950pr", "wall", "/models/hvac/aermec-fcz-bare-right-realistic-558.glb"],
  ["aermec-fcz950pr", "ceiling", "/models/hvac/aermec-fcz-bare-right-realistic-558.glb"],
  ["aermec-fcz200por", "wall", "/models/hvac/aermec-fcz-bare-right-realistic-453.glb"],
  ["aermec-fcz200por", "ceiling", "/models/hvac/aermec-fcz-bare-right-realistic-453.glb"],
  ["aermec-fcz950p", "wall", "/models/hvac/aermec-fcz-bare-realistic-558.glb"],
  ["aermec-fcz950po", "ceiling", "/models/hvac/aermec-fcz-bare-realistic-558.glb"],
  ["aermec-fcz100ppc", "wall", "/models/hvac/aermec-fcz-bare-realistic-453.glb"],
  ["aermec-fcz100ppc", "ceiling", "/models/hvac/aermec-fcz-bare-realistic-453.glb"],
  ["aermec-fcz950ppc", "wall", "/models/hvac/aermec-fcz-bare-realistic-558.glb"],
] as const)(
  "resolves the bare GLB url for %s on %s",
  (productId, mounting, url) => {
    let project = createProject();
    project = addRectangle(project, project.floors[0].id, {
      width: 8,
      length: 6,
      height: 2.7,
      name: "Sala",
    });
    project.rooms[0].ceilingHeightM = 2.2;
    project = applyFanCoil(project, project.rooms[0].id, productId, {
      mounting,
    });
    const unit = project.fanCoils![0];
    // Stesso item che FanCoilDuctedBody passa a DuctedMachineBody in posa.
    const item = { ...unit, ...airMachineDimensions(unit) };
    expect(ductedMachineModelUrl(item)).toBe(url);
  },
);

it("bare Aermec fuori gate resta senza url (schizzo), mai il Gree", () => {
  const base = { catalogVersion: "v", widthMm: 800, heightMm: 240, depthMm: 700 };
  expect(ductedMachineModelUrl({ ...base, productId: "aermec-fcz999inesistente" })).toBeUndefined();
  // Profondita stale (ne 453 ne 558): fanCoilModelUrl non risolve, niente fallback Gree.
  expect(ductedMachineModelUrl({ ...placedItem("aermec-fcz950pr", "wall"), depthMm: 500 })).toBeUndefined();
});

it("id generico entro il gate manuale usa la referenza Gree", () => {
  const base = { catalogVersion: "v", widthMm: 800, heightMm: 240, depthMm: 700 };
  expect(ductedMachineModelUrl({ ...base, productId: "gree-u-match-ducted" })).toBe(
    "/models/gree/u-match-ducted-realistic.glb",
  );
});

it("non risolve mai l'url cabinet per il cabinet FCZ a vista", () => {
  // aermec-fcz100 esiste in catalogo (famiglia FCZ con mobile): il gate sulle
  // famiglie bare deve escluderlo anche con catalogVersion valida.
  expect(ductedMachineModelUrl(placedItem("aermec-fcz100", "wall"))).toBeUndefined();
});

// Collegamento componente: DuctedMachineBody è senza hook, l'albero JSX si
// invoca e si ispeziona come in questo file per FanCoilMeshes.
it.each([
  ["aermec-fcz100pr", "wall", "/models/hvac/aermec-fcz-bare-right-realistic-453.glb"],
  ["aermec-fcz950pr", "ceiling", "/models/hvac/aermec-fcz-bare-right-realistic-558.glb"],
] as const)(
  "passa l'url bare a GreeDuctedBody per %s on %s",
  (productId, mounting, url) => {
    const tree = DuctedMachineBody({
      item: placedItem(productId, mounting),
      selected: false,
    });
    const body = tree.props.children.props.children;
    expect(body.type).toBe(GreeDuctedBody);
    expect(body.props.url).toBe(url);
  },
);
