import type { CeilingBand, Room } from "@/schemas/project";

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(Number.isFinite(value) ? value : min, min));

/** Pianta di un muro e della stanza: il vuoto della controparete in scala (1 cm = 2,4 px). */
export function DrywallSketch({
  intent,
  depthCm,
}: {
  intent: "new" | "existing";
  depthCm: number;
}) {
  const depth = clamp(depthCm * 2.4, 6, 72);
  const fresh = intent === "new";
  const wall = 18;
  const top = 14;
  // Nuova: pannello davanti al muro, il vuoto sta tra muro e pannello. Esistente: vuoto dietro il muro.
  const wallY = fresh ? top : top + depth;
  const voidY = fresh ? top + wall : top;
  const roomY = fresh ? top + wall + depth + 4 : top + depth + wall;
  return (
    <svg
      className="schema-inspector"
      viewBox="0 0 260 150"
      role="img"
      aria-label={
        fresh
          ? "Pianta: il pannello in cartongesso si aggiunge davanti al muro e riduce la stanza"
          : "Pianta: il vuoto si estende dietro il muro, la stanza resta invariata"
      }
    >
      <rect
        x="10"
        y={roomY}
        width="170"
        height={146 - roomY}
        className="schema-stanza"
      />
      <rect
        x="10"
        y={voidY}
        width="170"
        height={depth}
        className="schema-vuoto"
      />
      <rect
        x="10"
        y={wallY}
        width="170"
        height={wall}
        className="schema-muro-pieno"
      />
      {fresh && (
        <rect
          x="10"
          y={roomY - 4}
          width="170"
          height="4"
          className="schema-pannello"
        />
      )}
      <text x="188" y={wallY + 13} className="schema-testo">
        muro
      </text>
      <text x="188" y={voidY + depth / 2 + 4} className="schema-testo">
        vuoto{depthCm > 0 ? ` ${depthCm} cm` : ""}
      </text>
      {fresh && (
        <text x="188" y={roomY + 4} className="schema-testo">
          pannello
        </text>
      )}
      <text
        x="95"
        y={(roomY + 146) / 2 + 4}
        textAnchor="middle"
        className="schema-testo"
      >
        {fresh ? "stanza ridotta" : "stanza invariata"}
      </text>
    </svg>
  );
}

/** Sezione verticale: fascia ribassata lungo una parete. Con `band` è in scala, senza è un esempio. */
export function CeilingSketch({
  room,
  band,
}: {
  room: Room;
  band?: CeilingBand;
}) {
  const height = room.heightM;
  const k = 80 / height;
  const ceilingM = room.ceilingHeightM ?? height;
  const yCeiling = 110 - clamp(ceilingM * k, 20, 80);
  const yBand = band ? 110 - clamp(band.elevationM * k, 8, 80) : yCeiling + 28;
  const width = band ? clamp(band.depthM * k, 12, 110) : 60;
  return (
    <svg
      className="schema-inspector"
      viewBox="0 0 260 130"
      role="img"
      aria-label="Sezione: la fascia ribassata corre lungo la parete, sotto il controsoffitto della stanza"
    >
      <rect
        x="20"
        y="24"
        width="10"
        height="86"
        className="schema-muro-pieno"
      />
      <rect
        x="230"
        y="24"
        width="10"
        height="86"
        className="schema-muro-pieno"
      />
      <rect
        x="20"
        y="110"
        width="220"
        height="6"
        className="schema-muro-pieno"
      />
      <rect
        x="20"
        y="18"
        width="220"
        height={yCeiling - 18}
        className="schema-vuoto"
      />
      <rect
        x="30"
        y={yCeiling}
        width="200"
        height="1.5"
        className="schema-faccia-riempita"
      />
      <rect
        x="30"
        y={yCeiling}
        width={width}
        height={yBand - yCeiling}
        className="schema-muro-nuovo"
      />
      <path
        d={`M${30 + width + 8} ${yCeiling}V${yBand}M${30 + width + 8} ${yCeiling}l-3 6M${30 + width + 8} ${yCeiling}l3 6M${30 + width + 8} ${yBand}l-3 -6M${30 + width + 8} ${yBand}l3 -6`}
        className="schema-freccia"
      />
      <path
        d={`M30 ${yBand + 8}H${30 + width}M30 ${yBand + 8}l6 -3M30 ${yBand + 8}l6 3M${30 + width} ${yBand + 8}l-6 -3M${30 + width} ${yBand + 8}l-6 3`}
        className="schema-freccia"
      />
      <text
        x={30 + width + 14}
        y={(yCeiling + yBand) / 2 + 4}
        className="schema-testo"
      >
        quota inferiore
      </text>
      <text
        x={30 + width / 2}
        y={yBand + 20}
        textAnchor="middle"
        className="schema-testo"
      >
        larghezza
      </text>
      <text x="150" y="92" textAnchor="middle" className="schema-testo">
        stanza
      </text>
      <text x="230" y="14" textAnchor="end" className="schema-testo">
        solaio / controsoffitto
      </text>
    </svg>
  );
}

export type PlenumPortSide =
  | "rear"
  | "front"
  | "left"
  | "right"
  | "upper"
  | "lower"
  | "lateral"
  | "custom";

/** Pianta del plenum vista dall'alto: ogni stacco numerato sul lato da cui esce. */
export function PlenumSketch({
  positions,
  size,
  heightMm,
  machineSide,
}: {
  positions: PlenumPortSide[];
  size?: { widthMm: number; depthMm: number };
  /** Quota verticale di tabella (P): in pianta non si vede, ma è quella che deve
   * stare nel vespaio. Si quota sotto il corpo. */
  heightMm?: number | null;
  /** Lato del plenum rivolto alla macchina, nel riferimento del plenum. */
  machineSide?: "rear" | "front" | "left" | "right";
}) {
  const box = { x: 80, y: 46, w: 120, h: 62 };
  // Sopra e sotto non hanno un lato in pianta: vanno in due file dentro il
  // corpo, così non finiscono addosso al testo "plenum" né fra loro.
  const isVertical = (side: PlenumPortSide) =>
    side === "upper" || side === "lower";
  const edge = (side: PlenumPortSide) =>
    side === "custom" ? "rear" : side === "lateral" ? "rear" : side;
  const row = (side: PlenumPortSide) => (isVertical(side) ? side : edge(side));
  const place = (side: PlenumPortSide, rank: number, count: number) => {
    const t = (rank + 1) / (count + 1);
    switch (row(side)) {
      case "rear":
        return { x: box.x + box.w * t, y: box.y, dx: 0, dy: -18 };
      case "front":
        return { x: box.x + box.w * t, y: box.y + box.h, dx: 0, dy: 18 };
      case "left":
        return { x: box.x, y: box.y + box.h * t, dx: -18, dy: 0 };
      case "right":
        return { x: box.x + box.w, y: box.y + box.h * t, dx: 18, dy: 0 };
      case "upper":
        return { x: box.x + 24 + (box.w - 48) * t, y: box.y + 18, dx: 0, dy: 0 };
      case "lower":
        return {
          x: box.x + 24 + (box.w - 48) * t,
          y: box.y + box.h - 18,
          dx: 0,
          dy: 0,
        };
      default:
        return { x: box.x + box.w * t, y: box.y + box.h / 2, dx: 0, dy: 0 };
    }
  };
  const counts = new Map<string, number>();
  positions.forEach((side) =>
    counts.set(row(side), (counts.get(row(side)) ?? 0) + 1),
  );
  const hasVertical = positions.some(isVertical);
  // Etichette dei lati: fuori dal corpo, con "macchina" accanto al lato giusto.
  const sides = [
    { side: "rear", word: "dietro", x: box.x + box.w / 2, y: 12, anchor: "middle" },
    { side: "front", word: "davanti", x: box.x + box.w / 2, y: 146, anchor: "middle" },
    { side: "left", word: "sx", x: 2, y: 84, anchor: "start" },
    { side: "right", word: "dx", x: 258, y: 84, anchor: "end" },
  ] as const;
  const seen = new Map<string, number>();
  return (
    <svg
      className="schema-inspector"
      viewBox="0 0 260 150"
      role="img"
      aria-label={`Pianta del plenum vista dall’alto con ${positions.length} stacchi numerati${
        size ? `, corpo ${size.widthMm} × ${size.depthMm} mm` : ""
      }${typeof heightMm === "number" && heightMm > 0 ? `, altezza ${heightMm} mm` : ""}`}
    >
      <rect
        x={box.x}
        y={box.y}
        width={box.w}
        height={box.h}
        className="schema-plenum"
      />
      {!hasVertical && (
        <text
          x={box.x + box.w / 2}
          y={box.y + box.h / 2 + 4}
          textAnchor="middle"
          className="schema-testo"
        >
          plenum
        </text>
      )}
      {sides.map(({ side, word, x, y, anchor }) => {
        const machine = machineSide === side;
        const stacked = side === "left" || side === "right";
        return (
          <g key={side}>
            <text
              x={x}
              y={y}
              textAnchor={anchor}
              className={machine ? "schema-testo schema-macchina" : "schema-testo"}
            >
              {word}
              {machine && !stacked ? " · macchina" : ""}
            </text>
            {machine && stacked && (
              <text
                x={x}
                y={y - 28}
                textAnchor={anchor}
                className="schema-testo schema-macchina"
              >
                macchina
              </text>
            )}
          </g>
        );
      })}
      {positions.map((side, index) => {
        const key = row(side);
        const rank = seen.get(key) ?? 0;
        seen.set(key, rank + 1);
        const p = place(side, rank, counts.get(key) ?? 1);
        const vertical = isVertical(side);
        return (
          <g key={`${row(side)}-${rank}`}>
            {!vertical && (
              <line
                x1={p.x}
                y1={p.y}
                x2={p.x + p.dx}
                y2={p.y + p.dy}
                className="schema-stacco"
              />
            )}
            <circle
              cx={p.x + p.dx}
              cy={p.y + p.dy}
              r="8"
              className="schema-numero"
            />
            <text
              x={p.x + p.dx}
              y={p.y + p.dy + 4}
              textAnchor="middle"
              className="schema-numero-testo"
            >
              {index + 1}
            </text>
            {vertical && (
              <text
                x={p.x + p.dx}
                y={p.y + p.dy + (side === "upper" ? -12 : 16)}
                textAnchor="middle"
                fontSize="9"
                className="schema-testo"
              >
                {side === "upper" ? "↑" : "↓"}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

const hDim = (a: number, b: number, y: number) =>
  `M${a} ${y}H${b}M${a} ${y}l6 -3M${a} ${y}l6 3M${b} ${y}l-6 -3M${b} ${y}l-6 3`;
const vDim = (x: number, a: number, b: number) =>
  `M${x} ${a}V${b}M${x} ${a}l-3 6M${x} ${a}l3 6M${x} ${b}l-3 -6M${x} ${b}l3 -6`;

/** Prospetto del muro con il foro in scala e le quote da inserire. */
export function OpeningSketch({
  type,
  wallLengthM,
  wallHeightM,
  offsetM,
  widthM,
  heightM,
  sillM,
}: {
  type: "door" | "window";
  wallLengthM: number;
  wallHeightM: number;
  offsetM: number;
  widthM: number;
  heightM: number;
  sillM: number;
}) {
  const wall = { x: 24, y: 12, w: 212, h: 84 };
  const kx = wall.w / Math.max(wallLengthM, 0.1);
  const ky = wall.h / Math.max(wallHeightM, 0.1);
  const offset = clamp(offsetM, 0, wallLengthM);
  const sill = type === "window" ? clamp(sillM, 0, wallHeightM) : 0;
  const left = wall.x + offset * kx;
  const width = Math.max(2, Math.min(widthM, wallLengthM - offset) * kx);
  const bottom = wall.y + wall.h - sill * ky;
  const height = Math.max(2, Math.min(heightM, wallHeightM - sill) * ky);
  const dimY = wall.y + wall.h + 12;
  return (
    <svg
      className="schema-inspector"
      viewBox="0 0 260 130"
      role="img"
      aria-label={`Prospetto del muro: ${type === "door" ? "porta" : "finestra"} con distanza dall’inizio parete, larghezza e altezza del foro${type === "window" ? " e quota del davanzale" : ""}`}
    >
      <rect
        x={wall.x}
        y={wall.y}
        width={wall.w}
        height={wall.h}
        className="schema-stanza"
      />
      <rect
        x={left}
        y={bottom - height}
        width={width}
        height={height}
        className="schema-vuoto"
      />
      <rect
        x={wall.x - 4}
        y={wall.y + wall.h}
        width={wall.w + 8}
        height="3"
        className="schema-muro-pieno"
      />
      {offset * kx > 18 && (
        <>
          <path d={hDim(wall.x, left, dimY)} className="schema-freccia" />
          <text
            x={(wall.x + left) / 2}
            y={dimY + 14}
            textAnchor="middle"
            className="schema-testo"
          >
            distanza
          </text>
        </>
      )}
      <path d={hDim(left, left + width, dimY)} className="schema-freccia" />
      <text
        x={left + width / 2}
        y={dimY + 14}
        textAnchor="middle"
        className="schema-testo"
      >
        larghezza
      </text>
      <path
        d={vDim(left + width + 6, bottom - height, bottom)}
        className="schema-freccia"
      />
      <text
        x={left + width + 12}
        y={bottom - height / 2 + 4}
        className="schema-testo"
      >
        altezza
      </text>
      {sill * ky > 14 && (
        <>
          <path
            d={vDim(left - 6, bottom, wall.y + wall.h)}
            className="schema-freccia"
          />
          <text
            x={left - 12}
            y={bottom + (sill * ky) / 2 + 4}
            textAnchor="end"
            className="schema-testo"
          >
            davanzale
          </text>
        </>
      )}
      <text x={wall.x} y="8" className="schema-testo">
        inizio parete
      </text>
    </svg>
  );
}

/** Sezione laterale: dove sta il ventilconvettore rispetto al pavimento e alla parete o al soffitto. */
export function FanCoilSketch({
  mounting,
  elevationM,
  heightMm,
  depthMm,
  roomHeightM,
}: {
  mounting: "wall" | "ceiling";
  elevationM: number;
  heightMm: number;
  depthMm: number;
  roomHeightM: number;
}) {
  const floorY = 112;
  const k = 88 / Math.max(roomHeightM, 0.1);
  const unitH = clamp((heightMm / 1000) * k, 8, 60);
  const unitW = clamp((depthMm / 1000) * k, 10, 60);
  const level = floorY - clamp(elevationM, 0, roomHeightM) * k;
  const wall = mounting === "wall";
  const x = wall ? 50 : 110;
  const y = wall ? level - unitH / 2 : level - unitH;
  const ceilingY = floorY - roomHeightM * k;
  return (
    <svg
      className="schema-inspector"
      viewBox="0 0 260 130"
      role="img"
      aria-label={
        wall
          ? "Sezione: la quota è misurata dal pavimento al centro dell’unità a parete"
          : "Sezione: la quota è misurata dal pavimento alla faccia inferiore dell’unità a soffitto"
      }
    >
      <rect
        x="20"
        y={floorY}
        width="220"
        height="3"
        className="schema-muro-pieno"
      />
      {wall ? (
        <rect
          x="40"
          y={ceilingY}
          width="10"
          height={floorY - ceilingY}
          className="schema-muro-pieno"
        />
      ) : (
        <rect
          x="20"
          y={ceilingY - 3}
          width="220"
          height="3"
          className="schema-muro-pieno"
        />
      )}
      <rect
        x={x}
        y={y}
        width={unitW}
        height={unitH}
        className="schema-plenum"
      />
      <path d={`M${x} ${level}H214`} className="schema-faccia" />
      <path d={vDim(210, level, floorY)} className="schema-freccia" />
      <text
        x="204"
        y={(level + floorY) / 2 + 4}
        textAnchor="end"
        className="schema-testo"
      >
        {wall ? "quota centro" : "quota faccia inferiore"}
      </text>
      <text
        x={x + unitW / 2}
        y={y - 4}
        textAnchor="middle"
        className="schema-testo"
      >
        {wall ? "unità a parete" : "unità a soffitto"}
      </text>
    </svg>
  );
}
