import * as THREE from "three";
import type { SketchupModel } from "@/services/export/sketchup-schema";

/** The same visible geometry, with SketchUp's Z-up axes; values remain in metres. */
export function sketchupMeshes(root: THREE.Object3D): SketchupModel["meshes"] {
  root.updateWorldMatrix(true, true);
  const meshes: SketchupModel["meshes"] = [];
  let coordinates = 0;
  // Vettori riusati: un triangolo non deve allocarne sei.
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    edge1 = new THREE.Vector3(),
    edge2 = new THREE.Vector3();
  root.traverseVisible((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = object.geometry,
      index = geometry.index;
    const groups = Array.isArray(object.material)
      ? geometry.groups
      : [
          {
            start: 0,
            count: index?.count ?? geometry.attributes.position.count,
            materialIndex: 0,
          },
        ];
    const instances = object instanceof THREE.InstancedMesh ? object.count : 1;
    for (let instance = 0; instance < instances; instance++) {
      const matrix = object.matrixWorld.clone();
      if (object instanceof THREE.InstancedMesh) {
        const local = new THREE.Matrix4();
        object.getMatrixAt(instance, local);
        matrix.multiply(local);
      }
      for (const group of groups) {
        const material = Array.isArray(object.material)
          ? object.material[group.materialIndex ?? 0]
          : object.material;
        if (!material?.visible || material.opacity === 0) continue;
        if (
          !(material instanceof THREE.MeshStandardMaterial) &&
          !(material instanceof THREE.MeshBasicMaterial)
        )
          continue;
        const vertices: number[] = [];
        const end = Math.min(
          group.start + group.count,
          index?.count ?? geometry.attributes.position.count,
        );
        for (let i = group.start; i + 2 < end; i += 3) {
          object.getVertexPosition(
            index ? index.getX(i) : i,
            a,
          ).applyMatrix4(matrix);
          object.getVertexPosition(
            index ? index.getX(i + 1) : i + 1,
            b,
          ).applyMatrix4(matrix);
          object.getVertexPosition(
            index ? index.getX(i + 2) : i + 2,
            c,
          ).applyMatrix4(matrix);
          if (
            edge1.subVectors(b, a).cross(edge2.subVectors(c, a)).lengthSq() <
            1e-18
          )
            continue;
          vertices.push(a.x, -a.z, a.y, b.x, -b.z, b.y, c.x, -c.z, c.y);
        }
        if (!vertices.length) continue;
        coordinates += vertices.length;
        if (coordinates > 3000000 || meshes.length >= 10000)
          throw Error(
            "Modello troppo complesso per SKP. Esporta un piano più piccolo.",
          );
        const color = material.color.clone().convertLinearToSRGB();
        let parent: THREE.Object3D | null = object,
          device: THREE.Object3D | null = object;
        while (parent && !parent.name) parent = parent.parent;
        while (device && device.userData.sketchupGroup !== true)
          device = device.parent;
        meshes.push({
          name: (
            device?.name ||
            parent?.name ||
            `Geometria ${meshes.length + 1}`
          ).slice(0, 200),
          ...(device ? { groupId: device.uuid } : {}),
          vertices,
          color: [
            Math.round(color.r * 255),
            Math.round(color.g * 255),
            Math.round(color.b * 255),
            Math.round(material.opacity * 255),
          ],
        });
      }
    }
  });
  return meshes;
}
