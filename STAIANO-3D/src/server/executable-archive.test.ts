import { createRequire } from "node:module";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const { openArchive } = createRequire(import.meta.url)(
  "../../deploy/executable.cjs",
);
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
});
