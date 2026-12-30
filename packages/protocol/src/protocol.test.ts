import { describe, expect, it } from "vitest";
import { describeOp, isWriteOp, requiresApproval } from "./index";

describe("@galatea/protocol", () => {
  it("classifies read vs write DOM ops", () => {
    expect(isWriteOp({ type: "read_tree" })).toBe(false);
    expect(isWriteOp({ type: "extract_tables" })).toBe(false);
    expect(isWriteOp({ type: "set_value", selector: "input", value: "abc" })).toBe(true);
    expect(isWriteOp({ type: "set_html", selector: "#app", html: "<b>hi</b>" })).toBe(true);
    expect(isWriteOp({ type: "cdp_command", method: "DOM.getDocument" })).toBe(true);
  });

  it("enforces approval modes", () => {
    const readOp = { type: "read_tree" as const };
    const writeOp = { type: "click" as const, galateaId: "g1" };

    expect(requiresApproval(readOp, "auto")).toBe(false);
    expect(requiresApproval(writeOp, "auto")).toBe(false);
    expect(requiresApproval(readOp, "writes")).toBe(false);
    expect(requiresApproval(writeOp, "writes")).toBe(true);
    expect(requiresApproval(readOp, "always")).toBe(true);
  });

  it("formats human-readable op descriptions", () => {
    expect(describeOp({ type: "click", galateaId: "g4" })).toBe("click [galatea:g4]");
    expect(describeOp({ type: "set_text", selector: "h1", text: "Hello" })).toBe("set_text h1");
    expect(describeOp({ type: "cdp_command", method: "Page.captureScreenshot" })).toBe("cdp_command Page.captureScreenshot");
  });
});
