import type { CeilingBand, Room } from "@/schemas/project";
import { formatNumber } from "@/utils/format";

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

// Frecce grandi per le quote dell'apertura (quelle piccole servono agli schemi compatti).
const dimH = (a: number, b: number, y: number) =>
  `M${a} ${y}H${b}M${a} ${y}l10 -4.5M${a} ${y}l10 4.5M${b} ${y}l-10 -4.5M${b} ${y}l-10 4.5`;
const dimV = (x: number, a: number, b: number) =>
  `M${x} ${a}V${b}M${x} ${a}l-4.5 10M${x} ${a}l4.5 10M${x} ${b}l-4.5 -10M${x} ${b}l4.5 -10`;

/** Prospetto del muro in scala unica, con le quote numeriche sulle frecce.
 * hinge/swing sono opzionali: servono solo a disegnare l'arco della porta. */
export function OpeningSketch({
  type,
  wallLengthM,
  wallHeightM,
  offsetM,
  widthM,
  heightM,
  sillM,
  hinge = "start",
  swing = "right",
}: {
  type: "door" | "window";
  wallLengthM: number;
  wallHeightM: number;
  offsetM: number;
  widthM: number;
  heightM: number;
  sillM: number;
  hinge?: "start" | "end";
  swing?: "right" | "left";
}) {
  const W = 560;
  const H = 350;
  const floorY = 262;
  const availX = 54;
  const availW = 376;
  const len = Math.max(Number.isFinite(wallLengthM) ? wallLengthM : 0, 0.1);
  const hgt = Math.max(Number.isFinite(wallHeightM) ? wallHeightM : 0, 0.1);
  // Scala unica: il foro mantiene le proporzioni reali, la parete sta centrata.
  const k = Math.min(availW / len, 208 / hgt);
  const wallW = len * k;
  const wallH = hgt * k;
  const wallX = availX + (availW - wallW) / 2;
  const wallRight = wallX + wallW;
  const wallTop = floorY - wallH;
  const num = (v: number) => (Number.isFinite(v) ? v : 0);
  const off = num(offsetM);
  const wid = num(widthM);
  const hei = num(heightM);
  const sill = type === "window" ? num(sillM) : 0;
  const leftRaw = wallX + off * k;
  const rightRaw = leftRaw + wid * k;
  const bottomRaw = floorY - sill * k;
  const topRaw = bottomRaw - hei * k;
  const left = clamp(leftRaw, wallX, wallRight);
  const right = Math.max(left, clamp(rightRaw, wallX, wallRight));
  const bottom = clamp(bottomRaw, wallTop, floorY);
  const top = Math.min(bottom, clamp(topRaw, wallTop, floorY));
  const openW = right - left;
  const openH = bottom - top;
  const fuori =
    off < 0 ||
    sill < 0 ||
    off + wid > len + 1e-7 ||
    sill + hei > hgt + 1e-7;
  // Parti del foro fuori dalla parete, disegnate in rosso tratteggiato.
  const oltre: { x: number; y: number; w: number; h: number }[] = [];
  if (rightRaw > wallRight && openW > 1 && openH > 1)
    oltre.push({
      x: wallRight,
      y: top,
      w: Math.min(rightRaw, W - 8) - wallRight,
      h: openH,
    });
  if (leftRaw < wallX && openW > 1 && openH > 1)
    oltre.push({
      x: Math.max(leftRaw, 4),
      y: top,
      w: wallX - Math.max(leftRaw, 4),
      h: openH,
    });
  if (topRaw < wallTop && openW > 1)
    oltre.push({
      x: left,
      y: Math.max(topRaw, 6),
      w: openW,
      h: wallTop - Math.max(topRaw, 6),
    });
  if (bottomRaw > floorY && openW > 1)
    oltre.push({
      x: left,
      y: floorY,
      w: openW,
      h: Math.min(bottomRaw, H - 6) - floorY,
    });
  const dimOffsetY = floorY + 38;
  const dimWidthY = floorY + 68;
  const mostraDistanza = off * k > 34;
  const mostraDavanzale = type === "window" && sill * k > 24;
  const dimHeightX = wallRight + 18;
  const dimSillX = left - 16;
  // Arco della porta: dal lato cerniera verso il lato libero.
  const hingeEnd = hinge === "end";
  const pivotX = hingeEnd ? right - 3 : left + 3;
  const freeDir = hingeEnd ? -1 : 1;
  const arcR = Math.min(openW * 0.72, openH * 0.72, 96);
  const arcMidX = pivotX + freeDir * arcR * 0.7071;
  const arcMidY = bottom - arcR * 0.7071;
  // La punta segue il verso: destra lungo l'arco, sinistra all'indietro.
  const verso = swing === "right" ? 1 : -1;
  const tanX = freeDir * 0.7071 * verso;
  const tanY = 0.7071 * verso;
  const punta = (segno: number) => ({
    x: arcMidX - tanX * 11 + -tanY * 5 * segno,
    y: arcMidY - tanY * 11 + tanX * 5 * segno,
  });
  const ala1 = punta(1);
  const ala2 = punta(-1);
  const metro = (v: number) => `${formatNumber(v)} m`;
  return (
    <svg
      className="schema-inspector schema-apertura"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Prospetto: ${type === "door" ? "porta" : "finestra"} da ${metro(off)}, larga ${metro(wid)}, alta ${metro(hei)}${type === "window" ? `, davanzale ${metro(sill)}` : `, cerniera ${hingeEnd ? "a destra" : "a sinistra"}, si apre verso ${swing === "right" ? "destra" : "sinistra"}`}${fuori ? ", foro fuori dal muro" : ""}`}
    >
      <text x={wallX} y={wallTop - 12} className="schema-valore-piccolo">
        inizio parete
      </text>
      <text
        x={wallRight}
        y={wallTop - 12}
        textAnchor="end"
        className="schema-valore-piccolo"
      >
        fine parete
      </text>
      <rect
        x={wallX}
        y={wallTop}
        width={wallW}
        height={wallH}
        className="schema-stanza schema-apertura-muro"
      />
      <rect
        x={wallX - 10}
        y={floorY}
        width={wallW + 20}
        height="8"
        className="schema-muro-pieno"
      />
      {openW > 1 && openH > 1 && (
        <>
          <rect
            x={left}
            y={top}
            width={openW}
            height={openH}
            className="schema-vuoto"
          />
          {type === "door" ? (
            <>
              <rect
                x={left + 3}
                y={top + 3}
                width={Math.max(openW - 6, 2)}
                height={Math.max(openH - 3, 2)}
                className="schema-porta-pannello"
              />
              {arcR > 14 && (
                <>
                  <path
                    d={`M${pivotX} ${bottom - arcR}A${arcR} ${arcR} 0 0 ${freeDir > 0 ? 1 : 0} ${pivotX + freeDir * arcR} ${bottom}`}
                    className="schema-apertura-arco"
                  />
                  <path
                    d={`M${ala1.x} ${ala1.y}L${arcMidX} ${arcMidY}L${ala2.x} ${ala2.y}`}
                    className="schema-freccia"
                  />
                </>
              )}
              <line
                x1={pivotX}
                x2={pivotX}
                y1={top + 8}
                y2={top + 28}
                className="schema-porta-cerniera"
              />
              <line
                x1={pivotX}
                x2={pivotX}
                y1={bottom - 28}
                y2={bottom - 8}
                className="schema-porta-cerniera"
              />
              <circle
                cx={hingeEnd ? left + 14 : right - 14}
                cy={bottom - openH * 0.48}
                r="5"
                className="schema-maniglia"
              />
            </>
          ) : (
            <>
              <rect
                x={left + 3}
                y={top + 3}
                width={Math.max(openW - 6, 2)}
                height={Math.max(openH - 6, 2)}
                className="schema-finestra-vetro"
              />
              <path
                d={`M${left + openW / 2} ${top + 3}V${bottom - 3}M${left + 3} ${top + openH / 2}H${right - 3}`}
                className="schema-telaio"
              />
              <rect
                x={left - 5}
                y={bottom}
                width={openW + 10}
                height="6"
                className="schema-davanzale"
              />
            </>
          )}
        </>
      )}
      {oltre
        .filter((r) => r.w > 1 && r.h > 1)
        .map((r, i) => (
          <rect
            key={i}
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            className="schema-fuori"
          />
        ))}
      {mostraDistanza && (
        <>
          <path
            d={`M${wallX} ${floorY + 6}V${dimOffsetY + 5}M${left} ${floorY + 6}V${dimOffsetY + 5}`}
            className="schema-guida"
          />
          <path d={dimH(wallX, left, dimOffsetY)} className="schema-freccia" />
          <text
            x={(wallX + left) / 2}
            y={dimOffsetY - 7}
            textAnchor="middle"
            className="schema-valore"
          >
            {metro(off)}
          </text>
        </>
      )}
      {openW > 1 && (
        <>
          <path
            d={`M${left} ${floorY + 6}V${dimWidthY + 5}M${right} ${floorY + 6}V${dimWidthY + 5}`}
            className="schema-guida"
          />
          <path d={dimH(left, right, dimWidthY)} className="schema-freccia" />
          <text
            x={(left + right) / 2}
            y={dimWidthY - 7}
            textAnchor="middle"
            className="schema-valore"
          >
            {metro(wid)}
          </text>
        </>
      )}
      {openH > 10 && (
        <>
          <path
            d={`M${right + 4} ${top}H${dimHeightX + 4}M${right + 4} ${bottom}H${dimHeightX + 4}`}
            className="schema-guida"
          />
          <path
            d={dimV(dimHeightX, top, bottom)}
            className="schema-freccia"
          />
          <text
            x={dimHeightX + 9}
            y={(top + bottom) / 2 + 6}
            className="schema-valore"
          >
            {metro(hei)}
          </text>
        </>
      )}
      {mostraDavanzale && openH > 1 && (
        <>
          <path
            d={`M${dimSillX - 4} ${bottom}H${left - 4}M${dimSillX - 4} ${floorY}H${left - 4}`}
            className="schema-guida"
          />
          <path
            d={dimV(dimSillX, bottom, floorY)}
            className="schema-freccia"
          />
          <text
            x={dimSillX - 9}
            y={(bottom + floorY) / 2}
            textAnchor="middle"
            transform={`rotate(-90 ${dimSillX - 9} ${(bottom + floorY) / 2})`}
            className="schema-valore"
          >
            {metro(sill)}
          </text>
        </>
      )}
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
