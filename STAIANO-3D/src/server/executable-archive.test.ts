import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const { openArchive, pinLicenseEnvironment, verifyInstalledExecutable } =
  createRequire(import.meta.url)("../../deploy/executable.cjs");
const magic = "STAIANO-ARCHIVE-2\n";

/** Contenitore del runtime come lo scrive scripts/build-executable.mjs. */
function container(files: Record<string, string>) {
  const names = Object.keys(files);
  const blobs = names.map((name) => zstdCompressSync(Buffer.from(files[name])));
  const index: [string, number, number][] = [];
  let offset = 0;
  for (let position = 0; position < names.length; position++) {
    index.push([names[position], offset, blobs[position].length]);
    offset += blobs[position].length;
  }
  const header = zstdCompressSync(Buffer.from(JSON.stringify(index)), {
    params: { [constants.ZSTD_c_compressionLevel]: 4 },
  });
  const prefix = Buffer.alloc(magic.length + 4);
  prefix.write(magic, 0, "latin1");
  prefix.writeUInt32BE(header.length, magic.length);
  return Buffer.concat([prefix, header, ...blobs]);
}

/** Contenitore con indice e blob forniti dall'autore (indici ostili). */
function rawArchive(index: ArchiveEntry[], blobs: Buffer[]) {
  const header = zstdCompressSync(Buffer.from(JSON.stringify(index)), {
    params: { [constants.ZSTD_c_compressionLevel]: 4 },
  });
  const prefix = Buffer.alloc(magic.length + 4);
  prefix.write(magic, 0, "latin1");
  prefix.writeUInt32BE(header.length, magic.length);
  return Buffer.concat([prefix, header, ...blobs]);
}

/** Voce dell'indice: nome, offset assoluto nel contenitore e lunghezza. */
type ArchiveEntry = [string, number, number];

function read(archive: ReturnType<typeof openArchive>, name: string) {
  const entry = (archive.files as ArchiveEntry[]).find((file) => file[0] === name);
  if (!entry) throw new Error(`File assente: ${name}`);
  return zstdDecompressSync(
    archive.buffer.subarray(
      archive.start + entry[1],
      archive.start + entry[1] + entry[2],
    ),
  ).toString("utf8");
}

describe("archivio del runtime del pacchetto", () => {
  it("legge indice e contenuti del contenitore binario", () => {
    const archive = openArchive(
      container({
        "server.js": "console.log(1);",
        "public/modelli/a.glb": "x".repeat(1000),
        [".next-update/server/chunk.js"]: "module.exports = 1;",
      }),
    );
    expect((archive.files as ArchiveEntry[]).map((file) => file[0])).toEqual([
      "server.js",
      "public/modelli/a.glb",
      ".next-update/server/chunk.js",
    ]);
    expect(read(archive, "server.js")).toBe("console.log(1);");
    expect(read(archive, "public/modelli/a.glb")).toHaveLength(1000);
  });

  it("rifiuta un pacchetto di formato diverso", () => {
    expect(() =>
      openArchive(Buffer.from("STAIANO-ARCHIVE-1 gzip+base64")),
    ).toThrow(/non riconosciuto/);
    expect(() => openArchive(Buffer.from([1, 2, 3]))).toThrow(
      /non riconosciuto/,
    );
  });

  it("rifiuta un indice troncato o illeggibile", () => {
    const truncated = Buffer.alloc(magic.length + 4);
    truncated.write(magic, 0, "latin1");
    truncated.writeUInt32BE(4096, magic.length);
    expect(() => openArchive(truncated)).toThrow(/troncato/);

    const unreadable = Buffer.alloc(magic.length + 4 + 8);
    unreadable.write(magic, 0, "latin1");
    unreadable.writeUInt32BE(8, magic.length);
    unreadable.fill(0x7f, magic.length + 4);
    expect(() => openArchive(unreadable)).toThrow(/illeggibile/);
  });

  it("rifiuta nomi duplicati, intervalli sovrapposti e offset fuori contenitore", () => {
    const one = zstdCompressSync(Buffer.from("uno"));
    const two = zstdCompressSync(Buffer.from("due"));
    expect(() =>
      openArchive(
        rawArchive(
          [
            ["a.txt", 0, one.length],
            ["A.TXT", one.length, two.length],
          ],
          [one, two],
        ),
      ),
    ).toThrow(/duplicato/);
    expect(() =>
      openArchive(
        rawArchive(
          [
            ["a.txt", 0, 10],
            ["b.txt", 5, 10],
          ],
          [Buffer.alloc(20)],
        ),
      ),
    ).toThrow(/sovrapposti/);
    expect(() =>
      openArchive(rawArchive([["a.txt", 999, 10]], [one])),
    ).toThrow(/troncato/);
  });

  it("rifiuta nomi riservati Windows e segmenti con punto/spazio finale", () => {
    const blob = zstdCompressSync(Buffer.from("x"));
    for (const name of ["CON", "public/NUL.txt", "cartella./file.txt", "file /ok.txt"])
      expect(() => openArchive(rawArchive([[name, 0, blob.length]], [blob]))).toThrow(
        /Percorso del pacchetto non valido/,
      );
  });
});

describe("EXE installato e ambiente pinnato", () => {
  it("verifica SHA-256 vs active.json prima dell'unpack (skip solo demo)", async () => {
    const install = await mkdtemp(path.join(tmpdir(), "staiano-exe-"));
    try {
      const dataRoot = path.join(install, "data");
      const exe = path.join(install, "versions", "abc", "StaianoHVAC.exe");
      await mkdir(path.dirname(exe), { recursive: true });
      await writeFile(exe, "exe-bytes");
      const sha256 = createHash("sha256").update("exe-bytes").digest("hex");
      await writeFile(path.join(install, "active.json"), JSON.stringify({ sha256 }));
      expect(() => verifyInstalledExecutable(dataRoot, { demo: false }, exe)).not.toThrow();
      await writeFile(exe, "tampered");
      expect(() => verifyInstalledExecutable(dataRoot, { demo: false }, exe)).toThrow(/diverso/);
      expect(() => verifyInstalledExecutable(dataRoot, { demo: true }, exe)).not.toThrow();
      await rm(path.join(install, "active.json"));
      expect(() => verifyInstalledExecutable(dataRoot, { demo: false }, exe)).not.toThrow();
    } finally {
      await rm(install, { recursive: true, force: true });
    }
  });

  it("adotta l'EXE in versions/<proprio hash> e rifiuta gli altri mismatch", async () => {
    const install = await mkdtemp(path.join(tmpdir(), "staiano-exe-"));
    try {
      const dataRoot = path.join(install, "data");
      const activeFile = path.join(install, "active.json");
      const oldSha256 = createHash("sha256").update("old-exe-bytes").digest("hex");
      const newSha256 = createHash("sha256").update("new-exe-bytes").digest("hex");
      const staleActive = JSON.stringify({
        executable: path.join(install, "versions", oldSha256, "StaianoHVAC.exe"),
        sha256: oldSha256,
        commit: "active-commit",
        sequence: 7,
      });
      const readActive = async () => JSON.parse(await readFile(activeFile, "utf8"));

      // (a) mismatch ma EXE nella cartella col nome del proprio hash: adozione.
      const exe = path.join(install, "versions", newSha256, "StaianoHVAC.exe");
      await mkdir(path.dirname(exe), { recursive: true });
      await writeFile(exe, "new-exe-bytes");
      await writeFile(activeFile, staleActive);
      expect(() =>
        verifyInstalledExecutable(
          dataRoot,
          { demo: false, commit: "config-commit", sequence: 9 },
          exe,
        ),
      ).not.toThrow();
      await expect(readActive()).resolves.toMatchObject({
        executable: path.resolve(exe),
        sha256: newSha256,
        commit: "config-commit",
        sequence: 9,
        previousSha256: oldSha256,
      });

      // (a, fallback) senza commit/sequence in config valgono quelli di active.json.
      await writeFile(activeFile, staleActive);
      expect(() => verifyInstalledExecutable(dataRoot, { demo: false }, exe)).not.toThrow();
      await expect(readActive()).resolves.toMatchObject({
        sha256: newSha256,
        commit: "active-commit",
        sequence: 7,
        previousSha256: oldSha256,
      });

      // (b) mismatch con EXE fuori da versions/<hash del contenuto>: rifiuto.
      const outside = path.join(install, "altrove", "StaianoHVAC.exe");
      await mkdir(path.dirname(outside), { recursive: true });
      await writeFile(outside, "new-exe-bytes");
      await writeFile(activeFile, staleActive);
      expect(() =>
        verifyInstalledExecutable(
          dataRoot,
          { demo: false, commit: "config-commit" },
          outside,
        ),
      ).toThrow(/diverso/);
      await expect(readActive()).resolves.toMatchObject({ sha256: oldSha256 });

      // (c) file sostituito dentro la cartella del vecchio hash: rifiuto.
      const tampered = path.join(install, "versions", oldSha256, "StaianoHVAC.exe");
      await mkdir(path.dirname(tampered), { recursive: true });
      await writeFile(tampered, "new-exe-bytes");
      expect(() => verifyInstalledExecutable(dataRoot, { demo: false }, tampered)).toThrow(
        /diverso/,
      );
      await expect(readActive()).resolves.toMatchObject({ sha256: oldSha256 });
    } finally {
      await rm(install, { recursive: true, force: true });
    }
  });

  it("pin forzato delle finestre di licenza dopo loadEnvFile", () => {
    const previous = {
      tolerance: process.env.LICENSE_TOLERANCE_MINUTES,
      check: process.env.LICENSE_CHECK_MINUTES,
    };
    try {
      process.env.LICENSE_TOLERANCE_MINUTES = "999999999";
      process.env.LICENSE_CHECK_MINUTES = "999999999";
      pinLicenseEnvironment({});
      expect(process.env.LICENSE_TOLERANCE_MINUTES).toBe("1440");
      // Semantica min(env, cap): valori leciti <= cap sono rispettati, sopra il cap vale 1440.
      expect(process.env.LICENSE_CHECK_MINUTES).toBe("1440");
      pinLicenseEnvironment({ licenseToleranceMinutes: 60, licenseCheckMinutes: 5 });
      expect(process.env.LICENSE_TOLERANCE_MINUTES).toBe("60");
      expect(process.env.LICENSE_CHECK_MINUTES).toBe("5");
    } finally {
      for (const [key, value] of [
        ["LICENSE_TOLERANCE_MINUTES", previous.tolerance],
        ["LICENSE_CHECK_MINUTES", previous.check],
      ] as const)
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
  });
});
