import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  sameOrigin: vi.fn(),
  prepare: vi.fn(),
  install: vi.fn(),
  status: vi.fn(),
}));

vi.mock("@/server/auth", () => ({ isSameOrigin: mocks.sameOrigin }));
vi.mock("@/server/license-access", () => ({ isLicenseAdmin: mocks.admin }));
vi.mock("@/services/import/dwg-server", () => ({
  localDwgRequestAllowed: () => true,
}));
vi.mock("@/services/import/reconstruction-server", () => ({
  planRecognizerRuntime: async () => null,
  recognitionAiStatus: mocks.status,
  recognizerBusy: () => false,
  reconstructImage: vi.fn(),
}));
vi.mock("@/services/import/plan-recognizer-setup", () => ({
  installPython312: mocks.install,
  prepareRecognizer: mocks.prepare,
}));

import { GET, POST } from "./route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.sameOrigin.mockReturnValue(true);
  mocks.status.mockResolvedValue({ state: "installed" });
});

it("keeps GET read-only, including the former check parameter", async () => {
  const response = await GET(
    new Request("http://localhost/api/import/reconstruct?check=1"),
  );
  expect(response.status).toBe(200);
  expect(mocks.status).toHaveBeenCalledWith(false);
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.install).not.toHaveBeenCalled();
});

it("allows only an administrator to restart preparation", async () => {
  mocks.admin.mockResolvedValue(false);
  const request = () =>
    new NextRequest("http://localhost/api/import/reconstruct?action=check", {
      method: "POST",
    });
  expect((await POST(request())).status).toBe(200);
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.status).toHaveBeenCalledWith(true);

  mocks.admin.mockResolvedValue(true);
  expect((await POST(request())).status).toBe(200);
  expect(mocks.prepare).toHaveBeenCalledOnce();
  expect(mocks.status).toHaveBeenLastCalledWith(true);
});

it("rejects cross-origin preparation and Python installation", async () => {
  mocks.sameOrigin.mockReturnValue(false);
  mocks.admin.mockResolvedValue(true);
  for (const action of ["check", "install-python"]) {
    const response = await POST(
      new NextRequest(`http://localhost/api/import/reconstruct?action=${action}`, {
        method: "POST",
      }),
    );
    expect(response.status).toBe(403);
  }
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.install).not.toHaveBeenCalled();
});
