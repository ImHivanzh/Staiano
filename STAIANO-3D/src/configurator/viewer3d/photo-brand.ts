/**
 * Cornice del PNG esportato da F4: la fotografia resta intatta dentro un
 * passe-partout di carta, con il marchio e i recapiti in basso. Stile della
 * segnaletica: carta calda, inchiostro blu, un solo filetto, nessuna ombra.
 */
export const PHOTO_BRAND = {
  name: "STAIANO",
  subtitle: "POINT",
  phone: "351 805 1095",
  email: "expo@staianopoint.com",
  address: "Via Scafati 311 · Sant'Antonio Abate (NA)",
};

const PAPER = "#f4f1ec";
const INK = "#183c48";
const MUTED = "#52666c";
const RULE = "rgba(24, 60, 72, 0.18)";
const LOGO_ASPECT = 817 / 646;

export type PhotoFrame = {
  width: number;
  height: number;
  margin: number;
  footer: number;
  image: { x: number; y: number; width: number; height: number };
  /** Filetto fra fotografia e fascia dei recapiti. */
  ruleY: number;
  content: { top: number; height: number };
};

/** Proporzioni della cornice: margine pari su tre lati, fascia in basso. */
export function photoFrameLayout(
  imageWidth: number,
  imageHeight: number,
): PhotoFrame {
  const margin = Math.max(
    24,
    Math.round(Math.min(imageWidth, imageHeight) * 0.05),
  );
  const footer = Math.min(260, Math.max(104, Math.round(imageHeight * 0.13)));
  const height = margin + imageHeight + footer;
  const pad = footer * 0.19;
  return {
    width: imageWidth + margin * 2,
    height,
    margin,
    footer,
    image: { x: margin, y: margin, width: imageWidth, height: imageHeight },
    ruleY: margin + imageHeight,
    content: { top: margin + imageHeight + pad, height: footer - pad * 2 },
  };
}

/** Larghezza di un testo con spaziatura fra i caratteri, come nel marchio. */
export function trackedWidth(
  measure: (text: string) => number,
  text: string,
  gap: number,
) {
  if (!text) return 0;
  return measure(text) + gap * (text.length - 1);
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Immagine non caricata"));
    image.src = src;
  });
}

function drawTracked(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  gap: number,
) {
  let cursor = x;
  for (const character of text) {
    context.fillText(character, cursor, y);
    cursor += context.measureText(character).width + gap;
  }
}

/**
 * PNG del render con la cornice. Se un passaggio non riesce (logo assente,
 * canvas non disponibile) resta il PNG originale: l'esportazione non si perde.
 */
export async function brandPhoto(dataUrl: string): Promise<string> {
  const shot = await loadImage(dataUrl);
  const frame = photoFrameLayout(shot.naturalWidth, shot.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext("2d");
  if (!context) return dataUrl;
  await document.fonts?.ready;
  let mark: HTMLImageElement | null = null;
  try {
    mark = await loadImage("/logo.svg");
  } catch {
    mark = null;
  }

  context.fillStyle = PAPER;
  context.fillRect(0, 0, frame.width, frame.height);
  context.drawImage(shot, frame.image.x, frame.image.y);
  context.strokeStyle = RULE;
  context.lineWidth = 1;
  context.strokeRect(
    frame.image.x + 0.5,
    frame.image.y + 0.5,
    frame.image.width - 1,
    frame.image.height - 1,
  );
  context.beginPath();
  context.moveTo(frame.margin, frame.ruleY + 0.5);
  context.lineTo(frame.width - frame.margin, frame.ruleY + 0.5);
  context.stroke();

  const { content } = frame;
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillStyle = INK;

  // Blocco marchio: simbolo, nome spaziato, mestiere sotto.
  const logoHeight = content.height * 0.82;
  const logoWidth = mark ? logoHeight * LOGO_ASPECT : 0;
  let nameSize = content.height * 0.4;
  let subSize = content.height * 0.2;
  const spacing = mark ? content.height * 0.3 : 0;
  const textX = frame.margin + logoWidth + spacing;
  const available = frame.width - frame.margin * 2;

  const contact = [
    { text: PHOTO_BRAND.phone, size: content.height * 0.42, weight: "650" },
    { text: PHOTO_BRAND.email, size: content.height * 0.24, weight: "400" },
    { text: PHOTO_BRAND.address, size: content.height * 0.24, weight: "400" },
  ];

  // Una sola riga: se i due blocchi si toccano, si stringe tutto insieme.
  const brandWidth = () => {
    context.font = `700 ${nameSize}px Inter, "Segoe UI", sans-serif`;
    const name = trackedWidth(
      (text) => context.measureText(text).width,
      PHOTO_BRAND.name,
      nameSize * 0.16,
    );
    return logoWidth + spacing + name;
  };
  const contactWidth = () =>
    Math.max(
      ...contact.map((line) => {
        context.font = `${line.weight} ${line.size}px Inter, "Segoe UI", sans-serif`;
        return context.measureText(line.text).width;
      }),
    );
  let scale = 1;
  if (brandWidth() + contactWidth() > available * 0.98)
    scale = (available * 0.98) / (brandWidth() + contactWidth());
  nameSize *= scale;
  subSize *= scale;
  for (const line of contact) line.size *= scale;

  const stack = nameSize + subSize * 2.2;
  const stackTop = content.top + (content.height - stack) / 2;
  const nameBaseline = stackTop + nameSize * 0.78;
  if (mark)
    context.drawImage(
      mark,
      frame.margin,
      content.top + (content.height - logoHeight) / 2,
      logoWidth,
      logoHeight,
    );
  context.fillStyle = INK;
  context.font = `700 ${nameSize}px Inter, "Segoe UI", sans-serif`;
  drawTracked(context, PHOTO_BRAND.name, textX, nameBaseline, nameSize * 0.16);
  context.fillStyle = MUTED;
  context.font = `650 ${subSize}px Inter, "Segoe UI", sans-serif`;
  drawTracked(
    context,
    PHOTO_BRAND.subtitle,
    textX,
    nameBaseline + subSize * 1.9,
    subSize * 0.18,
  );

  // Recapiti a destra, allineati al bordo della fotografia.
  const total =
    contact[0].size * 1.2 + contact[1].size * 1.5 + contact[2].size * 1.5;
  let y = content.top + (content.height - total) / 2;
  context.textAlign = "right";
  context.textBaseline = "top";
  for (const [index, line] of contact.entries()) {
    context.fillStyle = index === 0 ? INK : MUTED;
    context.font = `${line.weight} ${line.size}px Inter, "Segoe UI", sans-serif`;
    context.fillText(line.text, frame.width - frame.margin, y);
    y += line.size * (index === 0 ? 1.2 : 1.5);
  }

  return canvas.toDataURL("image/png");
}
