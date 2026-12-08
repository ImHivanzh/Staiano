import { expect, it, vi } from "vitest";
import { readBoundedBody, RequestBodyTooLargeError } from "./request-body";

it("accetta un corpo suddiviso in blocchi fino al limite in byte", async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("ab"));
      controller.enqueue(new TextEncoder().encode("cd"));
      controller.close();
    },
  });
  const request = new Request("http://localhost", {
    method: "POST",
    body,
    duplex: "half",
  } as RequestInit);
  expect((await readBoundedBody(request, 4)).toString()).toBe("abcd");
});

it("interrompe la lettura quando i blocchi superano il limite", async () => {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("ab"));
      controller.enqueue(new TextEncoder().encode("cde"));
    },
    cancel,
  });
  const request = new Request("http://localhost", {
    method: "POST",
    body,
    duplex: "half",
  } as RequestInit);
  await expect(readBoundedBody(request, 4)).rejects.toBeInstanceOf(
    RequestBodyTooLargeError,
  );
  expect(cancel).toHaveBeenCalledOnce();
  expect(body.locked).toBe(false);
});

it("rifiuta subito una dimensione dichiarata eccessiva", async () => {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ cancel });
  const request = new Request("http://localhost", {
    method: "POST",
    body,
    headers: { "content-length": "5" },
    duplex: "half",
  } as RequestInit);
  await expect(readBoundedBody(request, 4)).rejects.toBeInstanceOf(
    RequestBodyTooLargeError,
  );
  expect(cancel).toHaveBeenCalledOnce();
});
