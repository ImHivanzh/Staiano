/**
 * Vettore 3D locale del dominio (OPT-BD-3): solo le operazioni che i moduli
 * migrati usano davvero, con le stesse formule di three `Vector3`
 * (sottrazione componente per componente, prodotto scalare x·x+y·y+z·z).
 * I `Vector3` di three restano assegnabili a `Vec3` per struttura.
 */
export type Vec3 = { x: number; y: number; z: number };

export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export const subVec3 = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.x - b.x,
  y: a.y - b.y,
  z: a.z - b.z,
});

export const dotVec3 = (a: Vec3, b: Vec3): number =>
  a.x * b.x + a.y * b.y + a.z * b.z;

export const lengthSqVec3 = (a: Vec3): number =>
  a.x * a.x + a.y * a.y + a.z * a.z;

export const addScaledVec3 = (a: Vec3, direction: Vec3, scale: number): Vec3 => ({
  x: a.x + direction.x * scale,
  y: a.y + direction.y * scale,
  z: a.z + direction.z * scale,
});

export const distanceSqVec3 = (a: Vec3, b: Vec3): number => {
  const dx = a.x - b.x,
    dy = a.y - b.y,
    dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
};
