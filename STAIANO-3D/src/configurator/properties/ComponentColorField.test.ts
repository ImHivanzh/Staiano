import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { createProject } from "@/domain/project";
import { ColorEditor, withComponentColor } from "./ComponentColorField";

describe("component color field", () => {
  it("sets and resets only the requested component color", () => {
    const project = { ...createProject("Colori"), componentColors: { a: "#112233", b: "#445566" } };
    const changed = withComponentColor(project, "a", "#AABBCC");
    expect(changed.componentColors).toEqual({ a: "#aabbcc", b: "#445566" });
    expect(project.componentColors.a).toBe("#112233");
    expect(withComponentColor(changed, "a", null).componentColors).toEqual({ b: "#445566" });
  });

  it("exposes the control with the saved value and disables edits for locked components", () => {
    const markup = renderToStaticMarkup(createElement(ColorEditor, {
      id: "a", saved: "#123456", disabled: true, commit: () => {},
    }));
    expect(markup).toContain('value="#123456"');
    expect(markup).toContain('aria-label="Colore personalizzato"');
    expect(markup).toMatch(/type="color"[^>]*disabled/);
  });
});
