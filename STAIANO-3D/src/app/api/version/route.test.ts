import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ role: "admin" as string | null }));
vi.mock("@/server/auth", () => ({
  SESSION_COOKIE: "session",
  getAccessConfig: async () => ({}),
  getSessionUser: () =>
    state.role
      ? { username: "utente", role: state.role, mustChangePassword: false }
      : null,
  isSameOrigin: (request: NextRequest) =>
    request.headers.get("origin") === "http://localhost",
}));
vi.mock("@/server/host-maintenance", () => ({ startUpdateTask: vi.fn() }));
import { POST } from "./route";
import { startUpdateTask } from "@/server/host-maintenance";

const request = () =>
  new NextRequest("http://localhost/api/version", {
    method: "POST",
    headers: { origin: "http://localhost" },
  });

beforeEach(() => {
  state.role = "admin";
  vi.mocked(startUpdateTask).mockClear();
});

it("starts the update only for administrators", async () => {
  expect((await POST(request())).status).toBe(202);
  expect(startUpdateTask).toHaveBeenCalledOnce();
  state.role = "operator";
  expect((await POST(request())).status).toBe(403);
  state.role = null;
  expect((await POST(request())).status).toBe(401);
  expect(startUpdateTask).toHaveBeenCalledOnce();
});
