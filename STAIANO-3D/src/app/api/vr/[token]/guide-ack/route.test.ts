import { expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createArHouseLink, setVrGuide, vrInfo } from "@/server/ar-bridge";
import { POST } from "./route";

process.env.STAIANO_AR_PORT = "0";

const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(8)]);
const rooms = [{ id: "r1", name: "Salotto", x: 0, z: 0 }];
const post = (token: string, body: unknown) =>
  POST(
    new NextRequest(`http://localhost/api/vr/${token}/guide-ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );

it("salva la conferma del visore senza sessione, solo versioni più recenti", async () => {
  const { token } = await createArHouseLink("Casa", glb, rooms);
  setVrGuide(token, "r1");
  setVrGuide(token, "r1");
  setVrGuide(token, "r1");
  expect((await post(token, { version: 2 })).status).toBe(204);
  expect(vrInfo(token)?.ackedGuideVersion).toBe(2);
  expect((await post(token, { version: 1 })).status).toBe(204);
  expect(vrInfo(token)?.ackedGuideVersion).toBe(2);
  expect((await post(token, { version: 3 })).status).toBe(204);
  expect(vrInfo(token)?.ackedGuideVersion).toBe(3);
  // Futura oltre la guida corrente (version 3): 400 e conferma invariata.
  expect((await post(token, { version: 4 })).status).toBe(400);
  expect(vrInfo(token)?.ackedGuideVersion).toBe(3);
});

it("valida corpo e token", async () => {
  const { token } = await createArHouseLink("Casa", glb, rooms);
  expect((await post(token, "not json")).status).toBe(400);
  expect((await post(token, { version: -1 })).status).toBe(400);
  expect((await post(token, { version: 1.5 })).status).toBe(400);
  expect((await post(token, {})).status).toBe(400);
  // Nessuna guida emessa (version 0): la 1 è futura e va rifiutata.
  expect((await post(token, { version: 1 })).status).toBe(400);
  expect((await post("scaduto", { version: 1 })).status).toBe(404);
});
