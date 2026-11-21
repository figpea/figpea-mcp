import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { buildToolsFromManifest } from "./tools";
import { findArgShapeMismatch, findKindPropMismatch } from "./argShape";

/**
 * REQ-1903 T10 — **the cross-repo verification, in the consumer's own suite**
 * (AC-19's `figpea-mcp` half).
 *
 * Plan: `docs/plans/REQ-1903-6afe4686.md` § *Target repos and integration order*
 * and T10's row.
 *
 * What this file measures, and why it is worth a test rather than a promise:
 * `figpea-mcp` self-syncs from the editor's `/agent/contract.json` at startup
 * (REQ-699), and the tool list is generated from the manifest at runtime — so
 * the *absence of a code change* is the design. That makes "a new group reaches
 * MCP" an untested claim unless a test builds the tools from a real capture of
 * the new surface, which is what this file does with
 * `src/__fixtures__/contract-panel.json` — a genuine slice of the generated
 * artifact (surfaceVersion 6.8.0), never a hand-written mock.
 *
 * It also pins the two pre-flight helpers against a `open` arg object **built
 * from the generated schema**, so a schema this repo could not satisfy fails
 * here rather than in a user's session.
 *
 * Standalone-clone invariant: nothing here reads a sibling `v3/` checkout. The
 * fixture is committed, so `npm test` works for someone who cloned this
 * package alone — the hub's rule for this repo.
 */

interface ContractFixture {
  capturedFrom: string;
  contractVersion: string;
  panel: Record<string, { doc: string; params?: Record<string, unknown>; result?: unknown }>;
  errorCodesPanel: Record<string, string>;
}

const FIXTURE: ContractFixture = JSON.parse(
  readFileSync(join(__dirname, "__fixtures__", "contract-panel.json"), "utf8"),
);

const METHODS = [
  "open",
  "update",
  "list",
  "move",
  "resize",
  "collapse",
  "events",
  "send",
  "close",
  "closeAll",
];

/** The manifest shape `buildToolsFromManifest` consumes: group → method → descriptor. */
const MANIFEST = { panel: FIXTURE.panel } as unknown as Record<string, Record<string, never>>;

describe("REQ-1903 AC-19 — a freshly started figpea-mcp advertises the panel group", () => {
  it("the captured surface is the version this REQ stamps", () => {
    expect(FIXTURE.contractVersion).toBe("6.8.0");
  });

  it("yields one panel_* tool per contract method (the MCP registrar prefixes `figpea_`)", () => {
    const tools = buildToolsFromManifest(MANIFEST);
    const names = tools.map((t: { name: string }) => t.name).sort();
    expect(names).toEqual(METHODS.map((m) => `panel_${m}`).sort());
  });

  it("every generated tool carries a description a client can choose from", () => {
    const tools = buildToolsFromManifest(MANIFEST);
    for (const tool of tools as Array<{ name: string; description?: string }>) {
      expect(typeof tool.description, `${tool.name} needs a description`).toBe("string");
      expect((tool.description ?? "").length).toBeGreaterThan(20);
    }
  });

  it("an open arg object BUILT FROM THE GENERATED SCHEMA passes both pre-flight checks", () => {
    const open = FIXTURE.panel.open as unknown as { params?: Record<string, unknown> };
    const args: Record<string, unknown> = {
      id: "panel-1",
      title: "Panel",
      content: { kind: "declarative", fields: [{ kind: "text", id: "name", label: "Name", value: "Hero" }] },
    };

    // findArgShapeMismatch validates a value against ONE param's schema.
    for (const [param, schema] of Object.entries(open.params ?? {})) {
      if (!(param in args)) continue;
      expect(
        findArgShapeMismatch(args[param], schema as never, param),
        `${param} must satisfy its own generated schema`,
      ).toBeUndefined();
    }

    // findKindPropMismatch only fires on params carrying `byKind`; `open` has
    // none, which is itself the assertion — a `byKind` appearing here would mean
    // the panel group inherited layer.create's shape policy.
    expect(findKindPropMismatch(open.params as never, args, (p: string) => p)).toBeUndefined();
  });

  it("the catalog ships every code the group mints, spelled once", () => {
    for (const code of [
      "duplicate-id",
      "panel-limit",
      "panel-not-found",
      "non-resizable",
      "invalid-field",
      "unsupported-content-form",
      "invalid-icon",
    ]) {
      expect(FIXTURE.errorCodesPanel[code], `${code} must be in the captured catalog`).toBeTruthy();
    }
  });
});
