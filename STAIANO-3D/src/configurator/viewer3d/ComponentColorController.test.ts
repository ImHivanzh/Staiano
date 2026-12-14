import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ComponentColorOverrides } from "./ComponentColorController";

describe("component color overrides", () => {
  it("keeps shared materials intact, updates colors and restores them", () => {
    const scene = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: "#ffffff" });
    const a = new THREE.Group();
    const b = new THREE.Group();
    a.userData.sketchupId = "a";
    b.userData.sketchupId = "b";
    const first = new THREE.Mesh(new THREE.BoxGeometry(), material);
    const second = new THREE.Mesh(new THREE.BoxGeometry(), material);
    a.add(first);
    b.add(second);
    scene.add(a, b);
    const overrides = new ComponentColorOverrides();
    overrides.update(scene, { a: "#e00000" });
    expect(first.material).not.toBe(material);
    expect((first.material as THREE.MeshStandardMaterial).color.getHexString()).toBe("e00000");
    expect(second.material).toBe(material);
    expect(material.color.getHexString()).toBe("ffffff");
    overrides.update(scene, { a: "#0066ff" });
    expect((first.material as THREE.MeshStandardMaterial).color.getHexString()).toBe("0066ff");
    overrides.update(scene, {});
    expect(first.material).toBe(material);
    overrides.clear();
  });

  it("does not inherit another component's color into an identified child", () => {
    const parent = new THREE.Group();
    parent.userData.sketchupId = "parent";
    const child = new THREE.Group();
    child.userData.sketchupId = "child";
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    child.add(mesh);
    parent.add(child);
    const overrides = new ComponentColorOverrides();
    overrides.update(parent, { parent: "#ff0000" });
    expect(mesh.material).toBe(material);
    overrides.update(parent, { parent: "#ff0000", child: "#00ff00" });
    expect((mesh.material as THREE.MeshStandardMaterial).color.getHexString()).toBe("00ff00");
    overrides.clear();
    expect(mesh.material).toBe(material);
  });

  it("colors a model added after the initial scene update", () => {
    const component = new THREE.Group();
    component.userData.sketchupId = "unit";
    const overrides = new ComponentColorOverrides();
    overrides.update(component, { unit: "#123456" });
    const original = new THREE.MeshStandardMaterial();
    const lateMesh = new THREE.Mesh(new THREE.BoxGeometry(), original);
    component.add(lateMesh);
    overrides.update(component, { unit: "#123456" });
    expect((lateMesh.material as THREE.MeshStandardMaterial).color.getHexString()).toBe("123456");
    overrides.clear();
    expect(lateMesh.material).toBe(original);
  });

  it("restores status colors while an alert is active and leaves flow overlays alone", () => {
    const duct = new THREE.Group();
    duct.userData.sketchupId = "duct";
    const original = new THREE.MeshStandardMaterial({ color: "#dc2626" });
    const body = new THREE.Mesh(new THREE.BoxGeometry(), original);
    const flowMaterial = new THREE.MeshBasicMaterial({ color: "#d5faff" });
    const flow = new THREE.Mesh(new THREE.BoxGeometry(), flowMaterial);
    flow.userData.componentColorDisabled = true;
    duct.add(body, flow);
    const overrides = new ComponentColorOverrides();
    overrides.update(duct, { duct: "#00ff00" });
    expect((body.material as THREE.MeshStandardMaterial).color.getHexString()).toBe("00ff00");
    expect(flow.material).toBe(flowMaterial);
    duct.userData.componentColorDisabled = true;
    overrides.update(duct, { duct: "#00ff00" });
    expect(body.material).toBe(original);
    expect(original.color.getHexString()).toBe("dc2626");
    duct.userData.componentColorDisabled = false;
    overrides.update(duct, { duct: "#00ff00" });
    expect((body.material as THREE.MeshStandardMaterial).color.getHexString()).toBe("00ff00");
    overrides.clear();
  });
});
