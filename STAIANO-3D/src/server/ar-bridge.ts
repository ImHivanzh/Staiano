import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";

/** Ponte AR: porta separata, aperta solo mentre esiste almeno un link valido. */
export const AR_TTL_MS = 30 * 60 * 1000;
// Limita la memoria trattenuta dai link condivisi e il numero di timer attivi.
const MAX_ACTIVE_LINKS = 64;
const MAX_RETAINED_GLB_BYTES = 256 * 1024 * 1024;

export type ArVariant = { label: string; url: string; glb?: Buffer };
export type ArItem = {
  label: string;
  variants: ArVariant[];
  /** Plastico (es. la casa intera): si ingrandisce a pizzico invece di stare a grandezza reale. */
  scalable?: boolean;
  /** "room": stanza a grandezza reale, con avviso dedicato nella pagina. */
  kind?: "house" | "room";
};
/** Stanza raggiungibile dal visore: coordinate del modello GLB (metri). */
export type VrRoom = { id: string; name: string; x: number; z: number };
/** Ultima destinazione inviata al visore; version cresce a ogni comando. */
export type VrGuide = { version: number; roomId: string | null; label: string };
export class ArBridgeError extends Error {}

type Link = {
  expiresAt: number;
  items: ArItem[];
  rooms: VrRoom[];
  guide: VrGuide;
  /** Cambio stanza a link aperto: cresce a ogni aggiornamento. */
  version: number;
  /** Variante mostrata sul telefono (indice dell'elemento e della variante). */
  item: number;
  variant: number;
};
type State = {
  links: Map<string, Link>;
  server: Server | null;
  starting: Promise<number> | null;
};

const MODEL_URL = /^\/models\/[a-z0-9][a-z0-9_/-]*\.glb$/i;
const state: State = ((globalThis as Record<symbol, State>)[
  Symbol.for("staiano.arBridge")
] ??= { links: new Map(), server: null, starting: null });
const publicFile = (path: string) =>
  resolve(/* turbopackIgnore: true */ process.cwd(), "public", path);

function glbBytes(items: ArItem[]) {
  return items.reduce(
    (total, item) =>
      total +
      item.variants.reduce((sum, variant) => sum + (variant.glb?.length ?? 0), 0),
    0,
  );
}

function checkCapacity(items: ArItem[], replacing?: Link) {
  const now = Date.now();
  let count = 0;
  let bytes = glbBytes(items);
  for (const [token, link] of state.links) {
    if (link.expiresAt <= now) {
      state.links.delete(token);
      if (link === replacing) throw new ArBridgeError("Link AR scaduto.");
      continue;
    }
    count += 1;
    if (link !== replacing) bytes += glbBytes(link.items);
  }
  if (
    (!replacing && count >= MAX_ACTIVE_LINKS) ||
    bytes > MAX_RETAINED_GLB_BYTES
  )
    throw new ArBridgeError(
      "Troppi link AR attivi: attendi la scadenza di un link e riprova.",
    );
}

export function validateItems(value: unknown): ArItem[] {
  if (!Array.isArray(value) || !value.length || value.length > 8)
    throw new ArBridgeError("Elenco modelli non valido.");
  return value.map((raw) => {
    const item = raw as Partial<ArItem> | null;
    if (
      !item ||
      typeof item.label !== "string" ||
      !Array.isArray(item.variants) ||
      !item.variants.length ||
      item.variants.length > 40
    )
      throw new ArBridgeError("Modello non valido.");
    return {
      label: item.label.slice(0, 120),
      variants: item.variants.map((variant: Partial<ArVariant>) => {
        if (
          typeof variant?.label !== "string" ||
          typeof variant.url !== "string" ||
          !MODEL_URL.test(variant.url) ||
          !existsSync(publicFile(variant.url.slice(1)))
        )
          throw new ArBridgeError("Modello 3D non disponibile.");
        return { label: variant.label.slice(0, 80), url: variant.url };
      }),
    };
  });
}

/** Stanze raggiungibili dal visore: id, nome e centro in coordinate del modello. */
export function validateRooms(value: unknown): VrRoom[] {
  if (!Array.isArray(value) || value.length > 200)
    throw new ArBridgeError("Elenco stanze non valido.");
  return value.map((raw) => {
    const room = raw as Partial<VrRoom> | null;
    if (
      !room ||
      typeof room.id !== "string" ||
      !room.id ||
      room.id.length > 120 ||
      typeof room.name !== "string" ||
      room.name.length > 100 ||
      typeof room.x !== "number" ||
      typeof room.z !== "number" ||
      !Number.isFinite(room.x) ||
      !Number.isFinite(room.z) ||
      Math.abs(room.x) > 10_000 ||
      Math.abs(room.z) > 10_000
    )
      throw new ArBridgeError("Stanza non valida.");
    return { id: room.id, name: room.name, x: room.x, z: room.z };
  });
}

/** Indirizzi IPv4 privati della postazione, schede virtuali in fondo. */
export function lanAddresses(): string[] {
  const found: { address: string; rank: number }[] = [];
  for (const [name, list] of Object.entries(networkInterfaces()))
    for (const entry of list ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      const [a, b] = entry.address.split(".").map(Number);
      const rank =
        (/vethernet|virtualbox|vmware|wsl|docker|hyper-v|vpn/i.test(name)
          ? 10
          : 0) +
        (a === 192 && b === 168
          ? 0
          : a === 10
            ? 1
            : a === 172 && b >= 16 && b <= 31
              ? 2
              : 99);
      if (rank < 99) found.push({ address: entry.address, rank });
    }
  return found.sort((x, y) => x.rank - y.rank).map((entry) => entry.address);
}

export function isLanAddress(address?: string) {
  const value = (address ?? "").replace(/^::ffff:/, "");
  return (
    value === "::1" ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
      value,
    ) ||
    /^(f[cd][0-9a-f]{2}:|fe80:)/i.test(value)
  );
}

export function isLoopbackHost(hostname: string) {
  return /^(?:localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/i.test(hostname);
}

/**
 * Link AR: prima l'origine con cui il client sta usando l'app (HTTPS del dominio
 * interno, porta delle API), poi le reti locali del ponte.
 */
export function arUrls(token: string, origin: string | null, port: number) {
  const urls: string[] = [];
  const current = origin ? new URL(origin) : null;
  if (current && !isLoopbackHost(current.hostname))
    urls.push(`${current.origin}/ar/${token}`);
  if (port)
    for (const host of lanAddresses()) {
      const url = `http://${host}:${port}/ar/${token}`;
      if (!urls.includes(url)) urls.push(url);
    }
  return urls;
}

/** Pagina VR: stessa origine dell'app; WebXR richiede un contesto sicuro (HTTPS). */
export function vrUrl(token: string, origin: string | null) {
  return origin ? `${origin}/vr/${token}` : null;
}

export function arLinkActive(token: string) {
  const link = state.links.get(token);
  return !!link && link.expiresAt > Date.now();
}

const activeLink = (token: string) => {
  const link = state.links.get(token);
  return link && link.expiresAt > Date.now() ? link : null;
};

/** Dati del visore: etichetta del link, elenco stanze e tipo di modello. */
export function vrInfo(token: string) {
  const link = activeLink(token);
  if (!link) return null;
  return {
    label: link.items[0]?.label ?? "Casa",
    rooms: link.rooms,
    kind: link.items[0]?.kind ?? null,
  };
}

/** Ultima destinazione richiesta dal computer (version 0 = nessuna ancora). */
export function vrGuide(token: string): VrGuide | null {
  return activeLink(token)?.guide ?? null;
}

/** Cambia stanza sul visore. null = link scaduto; stanza sconosciuta = errore. */
export function setVrGuide(token: string, roomId: string): VrGuide | null {
  const link = activeLink(token);
  if (!link) return null;
  const room = link.rooms.find((item) => item.id === roomId);
  if (!room) throw new ArBridgeError("Stanza non trovata.");
  link.guide = {
    version: link.guide.version + 1,
    roomId: room.id,
    label: room.name,
  };
  return link.guide;
}

/** Cambia la stanza mostrata dal link senza rigenerare token e QR. */
export function setArRoom(token: string, label: string, glb: Buffer) {
  const link = activeLink(token);
  if (!link) return null;
  const item = link.items[0];
  if (!item || item.kind !== "room")
    throw new ArBridgeError("Il link aperto non è una stanza.");
  if (glb.length < 12 || glb.toString("latin1", 0, 4) !== "glTF")
    throw new ArBridgeError("Modello 3D non valido.");
  checkCapacity(
    [{ label, variants: [{ label: "Stanza", url: "", glb }] }],
    link,
  );
  item.label = label.slice(0, 120);
  item.variants = [{ label: "Stanza", url: "", glb }];
  link.variant = 0;
  link.version += 1;
  return { version: link.version, label: item.label };
}

/** Cambia la variante mostrata dal link (colore, modello) senza nuovo QR. */
export function setArVariant(token: string, variant: number, itemIndex = 0) {
  const link = activeLink(token);
  if (!link) return null;
  const item = link.items[itemIndex];
  if (
    !item ||
    !Number.isInteger(itemIndex) ||
    !Number.isInteger(variant) ||
    variant < 0 ||
    variant >= item.variants.length
  )
    throw new ArBridgeError("Variante non disponibile.");
  link.item = itemIndex;
  link.variant = variant;
  link.version += 1;
  return {
    version: link.version,
    item: itemIndex,
    variant,
    label: item.label,
    variantLabel: item.variants[variant].label,
  };
}

/** Stato minimo che il telefono interroga per seguire il cambio stanza. */
function arState(token: string) {
  const link = activeLink(token);
  if (!link) return null;
  return {
    version: link.version,
    item: link.item,
    variant: link.variant,
    label: link.items[0]?.label ?? "",
    kind: link.items[0]?.kind ?? null,
  };
}

const html = (token: string, link: Link) => {
  const data = JSON.stringify({
    token,
    expiresAt: link.expiresAt,
    version: link.version,
    item: link.item,
    variant: link.variant,
    items: link.items.map((item) => ({
      label: item.label,
      variants: item.variants.map((variant) => variant.label),
      scalable: !!item.scalable,
      kind: item.kind ?? null,
    })),
  }).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#edf2f6">
<link rel="icon" type="image/svg+xml" href="/ar/${token}/logo.svg">
<meta name="color-scheme" content="light">
<title>Aurum · Realtà aumentata</title>
<style>
@font-face{font-family:Inter;src:url("/ar/${token}/inter.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}
:root{color-scheme:light}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;height:100dvh;display:grid;grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden;background:#edf2f6;color:#183249;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:14px;line-height:1.45;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
::selection{background:#c0cfea;color:#183249}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;height:54px;padding:0 16px;background:#fff;border-bottom:1px solid #dfe6ed}
.brand{display:flex;align-items:center;gap:9px;flex:none;min-width:0}
.brand img{width:26px;height:26px;display:block}
.brand-name{display:block;font-size:14px;font-weight:650;letter-spacing:-.01em;line-height:1.15;white-space:nowrap}
.brand-name small{display:block;font-size:11px;font-weight:450;letter-spacing:0;color:#43586b}
.head{display:grid;justify-items:end;gap:1px;flex:1;min-width:0;overflow:hidden}
#title{max-width:100%;margin:0;font-size:16px;font-weight:650;letter-spacing:-.01em;line-height:1.25;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.count{display:flex;align-items:center;gap:5px;color:#43586b;width:100%;min-width:0}
.clock{width:14px;height:14px;flex:none}
#left{flex:1;min-width:0;margin:0;font-size:12px;color:#43586b;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.stage{position:relative;display:flex;flex-direction:column;min-height:0;padding:0}
.stage-frame{position:relative;flex:1;min-height:0;background:#0b111b;overflow:hidden}
#mv{position:absolute;inset:0;width:100%;height:100%;display:block;background:#0b111b;--poster-color:transparent}
#hint{position:absolute;top:12px;left:12px;z-index:2;max-width:min(430px,calc(100% - 24px));margin:0;padding:8px 12px;border-radius:10px;background:rgba(255,255,255,.94);color:#2c4257;font-size:12.5px;line-height:1.45;pointer-events:none;box-shadow:0 2px 10px rgba(8,15,26,.25)}
.sheet{display:grid;gap:12px;padding:14px 16px calc(14px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #dfe6ed}
.group{display:grid;gap:6px}
.group-item:has(#item[hidden]),.group-tools:has(#tools[hidden]){display:none}
.group-variants:has(#variants>button:only-of-type) .micro{display:none}
.micro{font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#43586b}
#item{width:100%;height:44px;padding:0 12px;border:1px solid #bac8d6;border-radius:8px;background:#fff;color:#183249;font:inherit;font-size:14px}
#item[hidden]{display:none}
#variants{min-height:44px;display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;scrollbar-width:thin;scrollbar-color:#bac8d6 transparent}
#variants::-webkit-scrollbar{height:6px}
#variants::-webkit-scrollbar-thumb{background:#bac8d6;border-radius:99px}
#tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#tools[hidden]{display:none}
#variants button,#tools button{flex:none;min-height:44px;padding:10px 16px;border:1px solid #bac8d6;border-radius:8px;background:#fff;color:#43586b;font:inherit;font-size:13.5px;font-weight:500;white-space:nowrap;cursor:pointer;transition:background .12s,color .12s}
#variants button:hover,#tools button:hover{background:#f4f7fa;color:#183249}
#variants button[aria-pressed=true],#tools button[aria-pressed=true]{background:#365aa8;border-color:#365aa8;color:#fff}
#variants button[aria-pressed=true]:hover,#tools button[aria-pressed=true]:hover{background:#294781;border-color:#294781}
button:active,a.vr-open:active,.ar:active{transform:translateY(1px)}
button:focus-visible,select:focus-visible,a:focus-visible{outline:2px solid #365aa8;outline-offset:3px}
.ar{position:absolute;right:12px;bottom:12px;height:48px;padding:0 20px;display:inline-flex;align-items:center;gap:8px;border:0;border-radius:8px;background:#365aa8;color:#fff;font:600 15px Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(24,50,73,.28)}
.ar-ico{width:19px;height:19px;flex:none}
.ar:hover{background:#294781}
.vr-open{display:flex;align-items:center;justify-content:center;min-height:48px;padding:0 18px;border-radius:8px;background:#365aa8;color:#fff;font-weight:600;font-size:15px;text-decoration:none}
.vr-open:hover{background:#294781}
.vr-open[hidden]{display:none}
.credit{margin:0;font-size:11px;letter-spacing:.03em;color:#43586b;cursor:default}
.scaduto{grid-row:1/-1;min-height:100dvh;display:grid;place-items:center;padding:24px}
.scaduto-carta{width:min(400px,100%);display:grid;gap:10px;padding:28px;background:#fff;border:1px solid #dfe6ed;border-radius:16px;box-shadow:0 1px 3px rgba(19,24,32,.06),0 8px 24px rgba(19,24,32,.07)}
.scaduto .occhiello{font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#43586b}
.scaduto h1{margin:0;font-size:24px;letter-spacing:-.02em}
.scaduto p{margin:0;font-size:15px;line-height:1.6;color:#43586b}
@media (max-width:400px){
header{padding:0 12px;gap:8px}
.brand img{width:22px;height:22px}
#title{font-size:15px}
.sheet{padding-left:12px;padding-right:12px}
#hint{top:10px;left:10px}
}
</style>
</head>
<body>
<header>
<div class="brand"><img src="/ar/${token}/logo.svg" width="26" height="26" alt=""><span class="brand-name">Aurum<small>Realtà aumentata</small></span></div>
<div class="head"><h1 id="title"></h1><span class="count"><svg class="clock" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg><p id="left"></p></span></div>
</header>
<main class="stage">
<div class="stage-frame">
<model-viewer id="mv" ar ar-modes="webxr scene-viewer quick-look" ar-scale="fixed" camera-controls touch-action="pan-y" min-camera-orbit="auto auto 0.3m" shadow-intensity="1" environment-image="neutral" alt="Modello 3D"><button slot="ar-button" class="ar"><svg class="ar-ico" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2.5 21 7.5v9L12 21.5 3 16.5v-9Z"/><path d="M3 7.5 12 12.5 21 7.5"/><path d="M12 12.5v9"/></svg>Vedi nella stanza (AR)</button></model-viewer>
</div>
<p id="hint">Modello 3D della casa.</p>
</main>
<footer class="sheet">
<div class="group group-item"><label class="micro" for="item">Modello</label><select id="item" hidden aria-label="Modello"></select></div>
<div class="group group-variants"><span class="micro">Finitura</span><div id="variants"></div></div>
<div class="group group-tools"><span class="micro">Strumento</span><div id="tools" hidden><button id="flame" hidden aria-pressed="false">Accendi fiamma</button></div></div>
<a id="vr-open" class="vr-open" href="/vr/${token}" hidden>Apri in VR sul visore</a>
<p class="credit">made by ivanbuonocore.dev</p>
</footer>
<script type="module" src="/ar/${token}/mv.js"></script>
<script type="module">
const D=${data},$=id=>document.getElementById(id),mv=$("mv");
let item=D.item||0,variant=D.variant||0,flame=false,glass=[],tex=null,raf=0,version=D.version;
const select=$("item");
D.items.forEach((x,i)=>select.add(new Option(x.label,i)));
select.hidden=D.items.length<2;
select.onchange=()=>{item=+select.value;variant=0;draw()};
function draw(){
  $("title").textContent=D.items[item].label;
  const box=$("variants");box.replaceChildren();
  D.items[item].variants.forEach((label,i)=>{const b=document.createElement("button");b.textContent=label;b.setAttribute("aria-pressed",i===variant);b.onclick=()=>{variant=i;draw()};box.append(b)});
  const scalable=D.items[item].scalable,kind=D.items[item].kind;
  mv.setAttribute("ar-scale",scalable?"auto":"fixed");
  // Stanza 1:1: sguardo dall'alto per leggere pavimento, pareti e macchina.
  mv.setAttribute("camera-orbit",kind==="room"?"35deg 55deg auto":"0deg 75deg auto");
  $("hint").textContent=kind==="room"
    ?"Stanza a grandezza reale: inquadra il pavimento, poi posiziona e ruota il modello per allinearlo a un angolo e alle pareti. Verifica le misure sul posto."
    :scalable?"Plastico della casa: appoggialo su un tavolo e pizzica per ingrandire.":"Appoggia il telefono sul pavimento: il modello compare a grandezza reale.";
  const src="/ar/"+D.token+"/m/"+item+"/"+variant+".glb"+(version>1?"?v="+version:"");
  if(mv.getAttribute("src")!==src)mv.setAttribute("src",src);
}
function paint(){
  cancelAnimationFrame(raf);
  if(!flame){glass.forEach(m=>m.setEmissiveFactor([0,0,0]));return}
  const t=performance.now()/1000,k=.8+.12*Math.sin(t*11)+.08*Math.sin(t*23+1);
  glass.forEach(m=>m.setEmissiveFactor([k,k*.85,k*.6]));
  raf=requestAnimationFrame(paint);
}
mv.addEventListener("load",async()=>{
  glass=mv.model.materials.filter(m=>/vetro/i.test(m.name));
  $("tools").hidden=!glass.length;
  $("flame").hidden=!glass.length;
  if(typeof mv.jumpCameraToGoal==="function")requestAnimationFrame(()=>mv.jumpCameraToGoal());
  try{tex=tex||await mv.createTexture("/ar/"+D.token+"/flame.png");glass.forEach(m=>m.emissiveTexture.setTexture(tex))}catch{}
  paint();
});
$("flame").onclick=e=>{flame=!flame;e.target.setAttribute("aria-pressed",flame);e.target.textContent=flame?"Spegni fiamma":"Accendi fiamma";paint()};
// Sul visore la stessa pagina offre la VR immersiva: scorciatoia alla /vr.
try{if(window.isSecureContext&&navigator.xr)navigator.xr.isSessionSupported("immersive-vr").then(ok=>{if(ok)$("vr-open").hidden=false}).catch(()=>{})}catch{}
// Link perso (scaduto o server riavviato): la pagina lo dice e smette di chiedere.
function expire(){
  document.body.innerHTML="<main class='scaduto'><section class='scaduto-carta'><span class='occhiello'>Aurum · Realtà aumentata</span><h1>Link scaduto</h1><p>Genera un nuovo link dal computer.</p></section></main>";
  clearInterval(timer);clearInterval(watch);
}
// Dal computer si può cambiare stanza o variante sullo stesso link: la pagina segue.
// Casa e prodotti a variante singola restano fermi.
const live=D.items[0].kind==="room"||D.items.length>1||D.items.some(x=>x.variants.length>1);
const watch=!live?0:setInterval(async()=>{
  try{
    const r=await fetch("/ar/"+D.token+"/state",{cache:"no-store"});
    if(!r.ok){if(r.status===404)expire();return}
    const s=await r.json();
    if(!s||s.version===version)return;
    version=s.version;
    if(typeof s.item==="number")item=s.item;
    if(typeof s.variant==="number")variant=s.variant;
    if(D.items[item])D.items[item].label=s.label;
    draw();
  }catch{}
},3000);
const tick=()=>{const s=Math.max(0,Math.round((D.expiresAt-Date.now())/1000));
  if(!s){expire();return}
  $("left").textContent=(D.items[item].kind==="room"?"Grandezza reale · ":"")+"Ancora "+Math.floor(s/60)+" min · solo rete locale"};
const timer=setInterval(tick,1000);tick();draw();
</script>
</body>
</html>`;
};

const FILES: Record<string, [string, string]> = {
  "mv.js": ["vendor/model-viewer/model-viewer.min.js", "text/javascript"],
  "flame.png": ["models/flame.png", "image/png"],
  "inter.woff2": ["fonts/Inter-Variable.woff2", "font/woff2"],
  "logo.svg": ["logo.svg", "image/svg+xml"],
};
const headers = (type: string) => ({
  "Content-Type": type,
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
});

/**
 * Pagina e file del link. Usato sia dal ponte sia dalla rotta /ar dell'app,
 * così telefono e Quest lavorano sulla stessa origine delle API.
 */
export async function arResponse(
  token: string,
  parts: string[],
): Promise<{ body: Buffer | string; type: string } | null> {
  const link = state.links.get(token);
  if (!link || link.expiresAt <= Date.now()) return null;
  if (!parts.length)
    return { body: html(token, link), type: "text/html; charset=utf-8" };
  if (parts.length === 1 && parts[0] === "state")
    return {
      body: JSON.stringify(arState(token)),
      type: "application/json; charset=utf-8",
    };
  const file = parts.length === 1 ? FILES[parts[0]] : undefined;
  let path = file?.[0];
  let type = file?.[1];
  if (parts[0] === "m" && parts.length === 3) {
    const variant =
      link.items[Number(parts[1])]?.variants[
        Number(parts[2].replace(/\.glb$/, ""))
      ];
    if (variant?.glb) return { body: variant.glb, type: "model/gltf-binary" };
    if (variant) [path, type] = [variant.url.slice(1), "model/gltf-binary"];
  }
  if (!path || !type) return null;
  try {
    return { body: await readFile(publicFile(path)), type };
  } catch {
    return null;
  }
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  const fail = (status: number, text: string) => {
    response.writeHead(status, headers("text/plain; charset=utf-8")).end(text);
  };
  if (!isLanAddress(request.socket.remoteAddress))
    return fail(403, "Solo rete locale.");
  if (request.method !== "GET") return fail(405, "Metodo non consentito.");
  const parts = new URL(request.url ?? "/", "http://ponte").pathname
    .split("/")
    .filter(Boolean);
  if (parts[0] !== "ar") return fail(404, "Non trovato.");
  const found = await arResponse(parts[1] ?? "", parts.slice(2)).catch(
    () => null,
  );
  if (!found) return fail(404, "Non trovato.");
  response.writeHead(200, headers(found.type)).end(found.body);
}

function listen(): Promise<number> {
  if (state.server?.listening)
    return Promise.resolve((state.server.address() as AddressInfo).port);
  const starting = (state.starting ??= new Promise<number>((done, reject) => {
    const server = createServer((request, response) => {
      handle(request, response).catch(() => {
        if (!response.headersSent) response.writeHead(500).end();
      });
    });
    const port = Number(process.env.STAIANO_AR_PORT ?? 3016);
    server.once("error", (error: NodeJS.ErrnoException) => {
      state.starting = null;
      reject(
        new ArBridgeError(
          error.code === "EADDRINUSE"
            ? `Porta ${port} occupata: imposta STAIANO_AR_PORT.`
            : "Impossibile aprire il ponte AR sulla rete locale.",
        ),
      );
    });
    server.listen(port, "0.0.0.0", () => {
      state.server = server;
      state.starting = null;
      done((server.address() as AddressInfo).port);
    });
  }));
  return starting;
}

/** Casa intera esportata dal browser: il GLB vive solo in memoria, per la durata del link. */
export async function createArHouseLink(
  label: string,
  glb: Buffer,
  rooms: unknown = [],
  ttlMs = AR_TTL_MS,
) {
  return registerGlb(label, glb, "house", true, validateRooms(rooms), ttlMs);
}

/** Stanza esportata 1:1: si appoggia al pavimento alla sua misura vera. */
export async function createArRoomLink(
  label: string,
  glb: Buffer,
  ttlMs = AR_TTL_MS,
) {
  return registerGlb(label, glb, "room", false, [], ttlMs);
}

async function registerGlb(
  label: string,
  glb: Buffer,
  kind: "house" | "room",
  scalable: boolean,
  rooms: VrRoom[],
  ttlMs: number,
) {
  if (glb.length < 12 || glb.toString("latin1", 0, 4) !== "glTF")
    throw new ArBridgeError("Modello 3D non valido.");
  return register(
    [
      {
        label: label.slice(0, 120),
        scalable,
        kind,
        variants: [
          { label: kind === "house" ? "Casa" : "Stanza", url: "", glb },
        ],
      },
    ],
    ttlMs,
    rooms,
  );
}

export async function createArLink(items: unknown, ttlMs = AR_TTL_MS) {
  return register(validateItems(items), ttlMs);
}

async function register(
  checked: ArItem[],
  ttlMs: number,
  rooms: VrRoom[] = [],
) {
  if (glbBytes(checked) > MAX_RETAINED_GLB_BYTES)
    throw new ArBridgeError("Modello 3D troppo grande per i link AR.");
  // La porta del ponte è solo un'alternativa: se è occupata o bloccata, il link
  // resta valido sull'origine dell'app (vedi arUrls).
  const port = await listen().catch(() => 0);
  // La verifica e l'inserimento sono sincroni anche con richieste concorrenti.
  checkCapacity(checked);
  const token = randomBytes(24).toString("base64url");
  const expiresAt = Date.now() + ttlMs;
  state.links.set(token, {
    expiresAt,
    items: checked,
    rooms,
    guide: { version: 0, roomId: null, label: "" },
    version: 1,
    item: 0,
    variant: 0,
  });
  setTimeout(() => {
    state.links.delete(token);
    if (!state.links.size) {
      state.server?.close();
      state.server?.closeAllConnections();
      state.server = null;
    }
  }, ttlMs).unref();
  return { token, expiresAt, port, rooms };
}
