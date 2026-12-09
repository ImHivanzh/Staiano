import { createReadStream } from "node:fs";
import { crc32 } from "node:zlib";

/** ZIP STORE: PDFs are already compressed; no additional dependency needed. */
export function zipFiles(files: { name: string; data: Buffer }[]) {
  const local: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    if (!file.name || file.name.includes("..") || /[\\/\x00]/.test(file.name))
      throw new Error("Nome ZIP non valido.");
    const name = Buffer.from(file.name, "utf8");
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(0x0021, 12); // 1 January 1980, valid DOS date.
    header.writeUInt32LE(crc32(file.data), 14);
    header.writeUInt32LE(file.data.length, 18);
    header.writeUInt32LE(file.data.length, 22);
    header.writeUInt16LE(name.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4);
    header.copy(directory, 6, 4, 30);
    directory.writeUInt32LE(offset, 42);
    local.push(header, name, file.data);
    central.push(directory, name);
    offset += header.length + name.length + file.data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(
    central.reduce((sum, part) => sum + part.length, 0),
    12,
  );
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

export type ZipStreamEntry =
  | { name: string; data: Buffer | Uint8Array; path?: undefined }
  | { name: string; path: string; data?: undefined };

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++)
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
/** CRC-32 incrementale: stato non finalizzato, XOR finale a carico del chiamante. */
function crcUpdate(state: number, data: Uint8Array) {
  let c = state;
  for (let i = 0; i < data.length; i++)
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return c >>> 0;
}

/**
 * ZIP STORE in streaming con data-descriptor (bit 3): CRC e dimensioni
 * sono calcolati mentre i file scorrono, le directory centrali (piccole)
 * si accumulano in memoria e chiudono lo stream. Niente Buffer concatenato
 * né terza copia dei documenti. I file su disco si leggono a chunk.
 */
export function zipFilesStream(
  files: ZipStreamEntry[],
): ReadableStream<Uint8Array> {
  for (const file of files)
    if (!file.name || file.name.includes("..") || /[\\/\x00]/.test(file.name))
      throw new Error("Nome ZIP non valido.");
  async function* generate(): AsyncGenerator<Uint8Array> {
    const central: Buffer[] = [];
    let offset = 0;
    for (const file of files) {
      const name = Buffer.from(file.name, "utf8");
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(0x0808, 6); // UTF-8 + data descriptor
      header.writeUInt16LE(0x0021, 12); // 1 January 1980, valid DOS date.
      header.writeUInt16LE(name.length, 26);
      yield header;
      yield name;
      let state = 0xffffffff,
        size = 0;
      if (file.path) {
        for await (const chunk of createReadStream(file.path, {
          highWaterMark: 1 << 20,
        })) {
          const data = chunk as Buffer;
          state = crcUpdate(state, data);
          size += data.length;
          yield data;
        }
      } else if (file.data) {
        const data = file.data;
        state = crcUpdate(state, data);
        size = data.length;
        yield data;
      }
      const crc = (state ^ 0xffffffff) >>> 0;
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(crc, 4);
      descriptor.writeUInt32LE(size, 8);
      descriptor.writeUInt32LE(size, 12);
      yield descriptor;
      const directory = Buffer.alloc(46);
      directory.writeUInt32LE(0x02014b50);
      directory.writeUInt16LE(20, 4); // version made by
      directory.writeUInt16LE(20, 6); // version needed
      directory.writeUInt16LE(0x0808, 8);
      directory.writeUInt16LE(0x0021, 14); // DOS date
      directory.writeUInt32LE(crc, 16);
      directory.writeUInt32LE(size, 20);
      directory.writeUInt32LE(size, 24);
      directory.writeUInt16LE(name.length, 28);
      directory.writeUInt32LE(offset, 42);
      central.push(directory, name);
      offset += header.length + name.length + size + descriptor.length;
    }
    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    yield Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    yield end;
  }
  const iterator = generate();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await iterator.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await iterator.return(undefined);
    },
  });
}
