import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import { executeDomOp, type RollbackRecord } from "./dom-engine";

describe("Galatea full R/W DOM engine", () => {
  it("reads full raw DOM tree including password inputs and open shadow DOM", () => {
    const dom = new JSDOM(`
      <html><head><title>Dev Page</title></head><body>
        <form id="login">
          <input id="pw" type="password" value="raw-dev-secret" />
          <button id="go">Submit</button>
        </form>
        <div id="host"></div>
      </body></html>
    `);
    const doc = dom.window.document;
    const host = doc.getElementById("host")!;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<span class="inner">Shadow Hello</span>`;

    const res = executeDomOp(doc, { type: "read_tree", includeShadowDom: true }, []);
    expect(res.ok).toBe(true);
    const json = JSON.stringify(res.data);
    expect(json).toContain("raw-dev-secret");
    expect(json).toContain("Shadow Hello");
  });

  it("indexes interactive elements, mutates DOM, and rolls back cleanly", () => {
    const dom = new JSDOM(`<html><body><input id="name" value="old" /><div id="box"><p>hello</p></div></body></html>`);
    const doc = dom.window.document;
    const stack: RollbackRecord[] = [];

    const idx = executeDomOp(doc, { type: "index_elements", showHints: true }, stack);
    expect(idx.ok).toBe(true);
    expect(doc.getElementById("name")?.getAttribute("data-galatea-id")).toBe("g1");

    const setRes = executeDomOp(doc, { type: "set_value", galateaId: "g1", value: "new-val" }, stack);
    expect(setRes.ok).toBe(true);
    expect((doc.getElementById("name") as HTMLInputElement).value).toBe("new-val");

    const htmlRes = executeDomOp(doc, { type: "set_html", selector: "#box", html: "<b>replaced</b>" }, stack);
    expect(htmlRes.ok).toBe(true);
    expect(doc.getElementById("box")?.innerHTML).toBe("<b>replaced</b>");

    const rb1 = executeDomOp(doc, { type: "rollback", rollbackId: htmlRes.rollbackId }, stack);
    expect(rb1.ok).toBe(true);
    expect(doc.getElementById("box")?.innerHTML).toBe("<p>hello</p>");

    const rb2 = executeDomOp(doc, { type: "rollback", rollbackId: setRes.rollbackId }, stack);
    expect(rb2.ok).toBe(true);
    expect((doc.getElementById("name") as HTMLInputElement).value).toBe("old");
  });
});
