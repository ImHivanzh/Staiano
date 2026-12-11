import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createArHouseLink } from "@/server/ar-bridge";

const state = vi.hoisted(() => ({ user: true }));
vi.mock("@/server/auth", () => ({
  SESSION_COOKIE: "session",
  getAccessConfig: async () => ({}),
  getSessionUser: () =>
    state.user ? { username: "operator", mustChangePassword: false } : null,
  isSameOrigin: (request: NextRequest) =>
    request.headers.get("origin") === "http://localhost",
  requestOrigin: () => "http://localhost",
}));
import { POST } from "./route";

process.env.STAIANO_AR_PORT = "0";

const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(8)]);
const refresh = (
  token: string,
  body: Buffer,
  origin = "http://localhost",
) =>
  POST(
    new NextRequest("http://localhost/api/ar/house", {
      method: "POST",
      headers: {
        origin,
        "Content-Type": "application/octet-stream",
        "X-AR-Token": token,
      },
      body: Uint8Array.from(body),
    }),
  );

beforeEach(() => {
  state.user = true;
});

it("il refresh casa richiede sessione: senza cookie è 401 anche con X-AR-Token", async () => {
  const { token } = await createArHouseLink("Casa", glb);
  state.user = false;
  const response = await refresh(token, glb);
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ message: "Accesso richiesto." });
});

it("il refresh casa rifiuta un'origine diversa da quella dell'app", async () => {
  const { token } = await createArHouseLink("Casa", glb);
  const response = await refresh(token, glb, "https://evil.example");
  expect(response.status).toBe(403);
});

it("il refresh casa oltre il cap di 60 MB è 413", async () => {
  const { token } = await createArHouseLink("Casa", glb);
  const huge = Buffer.alloc(60 * 1024 * 1024 + 1);
  huge.write("glTF");
  const response = await refresh(token, huge);
  expect(response.status).toBe(413);
});

it("il refresh casa valido rigenera sullo stesso token e dichiara sizeBytes", async () => {
  const { token } = await createArHouseLink("Casa", glb);
  const response = await refresh(token, glb);
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    version?: number;
    token?: string;
    sizeBytes?: number;
  };
  expect(body).toMatchObject({ version: 2, token, sizeBytes: glb.length });
});
