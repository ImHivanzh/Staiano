import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createArHouseLink, vrGuide } from "@/server/ar-bridge";

const state = vi.hoisted(() => ({ user: true }));
vi.mock("@/server/auth", () => ({
  SESSION_COOKIE: "session",
  getAccessConfig: async () => ({}),
  getSessionUser: () =>
    state.user ? { username: "operator", mustChangePassword: false } : null,
  isSameOrigin: (request: NextRequest) =>
    request.headers.get("origin") === "http://localhost",
}));
import { POST } from "./route";

process.env.STAIANO_AR_PORT = "0";

const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(8)]);
const rooms = [{ id: "r1", name: "Salotto", x: 0, z: 0 }];
const post = (body: unknown, origin = "http://localhost") =>
  POST(
    new NextRequest("http://localhost/api/vr/guide", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  state.user = true;
});

it("richiede sessione e origine del computer", async () => {
  const { token } = await createArHouseLink("Casa", glb, rooms);
  state.user = false;
  expect((await post({ token, roomId: "r1" })).status).toBe(401);
  state.user = true;
  expect(
    (await post({ token, roomId: "r1" }, "https://evil.example")).status,
  ).toBe(403);
});

it("valida richiesta, token e stanza", async () => {
  const { token } = await createArHouseLink("Casa", glb, rooms);
  expect((await post("not json")).status).toBe(400);
  expect((await post({ token, roomId: "" })).status).toBe(400);
  expect((await post({ token: "scaduto", roomId: "r1" })).status).toBe(404);
  expect((await post({ token, roomId: "missing" })).status).toBe(400);
});

it("porta il visore nella stanza e risponde con la versione", async () => {
  const { token } = await createArHouseLink("Casa", glb, rooms);
  const response = await post({ token, roomId: "r1" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, version: 1 });
  expect(vrGuide(token)?.roomId).toBe("r1");
});
