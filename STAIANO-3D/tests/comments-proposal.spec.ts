import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "./browser-test";

test("commenti e proposta beta: dialoghi si aprono e la proposta si genera al click", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/");
  const project = JSON.parse(
    readFileSync("tests/fixtures/realistic-home.hvacproj", "utf8"),
  );
  project.id = randomUUID();
  project.name = "Test commenti e proposta";
  await page.getByTestId("project-file").setInputFiles({
    name: "commenti-proposta.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(
    page.getByRole("heading", { name: project.name, exact: true }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Commenti e approvazioni" })
    .click();
  const comments = page.getByRole("dialog", {
    name: "Commenti e approvazioni",
  });
  await expect(comments).toBeVisible();
  await comments.getByPlaceholder("Scrivi un commento…").fill("Nota di revisione di prova");
  await comments
    .getByRole("button", { name: "Aggiungi commento" })
    .click();
  await expect(comments.getByText("Nota di revisione di prova")).toBeVisible();
  await comments.screenshot({ path: "tmp/preview/comments-dialog.png" });
  await comments.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(comments).not.toBeVisible();

  await page
    .getByRole("button", { name: "Proponi impianto (beta)" })
    .click();
  const proposal = page.getByRole("dialog", {
    name: "Proponi impianto (beta)",
  });
  await expect(proposal).toBeVisible();
  await proposal
    .getByRole("radio", { name: /Split aria-aria/ })
    .check();
  await proposal.getByRole("button", { name: "Continua" }).click();
  await proposal.getByRole("button", { name: "Genera proposta" }).click();
  await expect(
    proposal.getByRole("button", { name: "Crea bozze in pianta" }),
  ).toBeVisible();
  await proposal.screenshot({ path: "tmp/preview/proposal-dialog.png" });
  await proposal.getByRole("button", { name: "Crea bozze in pianta" }).click();
  await expect(proposal.getByText(/Create \d+ bozze/)).toBeVisible();
  await proposal.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(proposal).not.toBeVisible();
  await page
    .getByRole("button", { name: "Proponi impianto (beta)" })
    .click();
  await expect(proposal).toBeVisible();
  await expect(
    proposal.getByRole("heading", { name: "1 · Tipologia" }),
  ).toBeVisible();
  await expect(
    proposal.getByRole("button", { name: "Continua" }),
  ).toBeDisabled();
});
