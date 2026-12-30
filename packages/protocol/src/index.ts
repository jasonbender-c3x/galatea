export type ApprovalMode = "auto" | "writes" | "always";

export interface DomRectSummary {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DomSnapshotNode {
  tag: string;
  galateaId?: string;
  id?: string;
  classes?: string[];
  attributes?: Record<string, string>;
  text?: string;
  value?: string;
  checked?: boolean;
  interactive?: boolean;
  rect?: DomRectSummary;
  shadowChildren?: DomSnapshotNode[];
  children?: DomSnapshotNode[];
}

export interface IndexedElement {
  galateaId: string;
  tag: string;
  role?: string;
  type?: string;
  name?: string;
  text?: string;
  placeholder?: string;
  href?: string;
  value?: string;
  selector: string;
  rect: DomRectSummary;
}

export type InsertPosition = "beforebegin" | "afterbegin" | "beforeend" | "afterend";

export type DomOp =
  | {
      type: "read_tree";
      rootSelector?: string;
      maxDepth?: number;
      includeShadowDom?: boolean;
      includeRects?: boolean;
      interactiveOnly?: boolean;
    }
  | { type: "index_elements"; showHints?: boolean; rootSelector?: string }
  | { type: "clear_hints" }
  | { type: "query_selector"; selector: string; limit?: number }
  | { type: "extract_tables"; rootSelector?: string }
  | { type: "click"; galateaId?: string; selector?: string }
  | { type: "set_value"; galateaId?: string; selector?: string; value: string }
  | { type: "select_option"; galateaId?: string; selector?: string; value: string }
  | { type: "submit_form"; galateaId?: string; selector?: string }
  | { type: "focus"; galateaId?: string; selector?: string }
  | { type: "scroll_into_view"; galateaId?: string; selector?: string }
  | { type: "set_attribute"; galateaId?: string; selector?: string; name: string; value: string }
  | { type: "remove_attribute"; galateaId?: string; selector?: string; name: string }
  | { type: "set_text"; galateaId?: string; selector?: string; text: string }
  | { type: "set_html"; galateaId?: string; selector?: string; html: string }
  | {
      type: "insert_node";
      galateaId?: string;
      selector?: string;
      position: InsertPosition;
      html: string;
    }
  | { type: "remove_node"; galateaId?: string; selector?: string }
  | { type: "inject_css"; id: string; css: string }
  | { type: "remove_css"; id: string }
  | { type: "rollback"; rollbackId?: string }
  | { type: "cdp_command"; method: string; params?: Record<string, unknown> };

export interface DomOpResult {
  ok: boolean;
  data?: unknown;
  rollbackId?: string;
  error?: string;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  tabId?: number;
  url?: string;
  opType: string;
  target?: string;
  status: "approved" | "executed" | "denied" | "failed" | "rolled_back" | "halted";
  summary: string;
  rollbackId?: string;
  error?: string;
}

export interface TabInfo {
  id: number;
  title: string;
  url: string;
  active: boolean;
  inGalateaGroup: boolean;
}

export type WsMessage =
  | { type: "auth"; token: string; client: "extension" }
  | { type: "auth_ok"; nodeId: string; version: string }
  | { type: "auth_error"; error: string }
  | { type: "tab_state"; tabs: TabInfo[]; activeTabId?: number; halted: boolean }
  | { type: "dom_request"; requestId: string; tabId?: number; op: DomOp }
  | { type: "dom_response"; requestId: string; result: DomOpResult }
  | { type: "dom_mutation"; tabId: number; url: string; summary: string; count: number; timestamp: string }
  | { type: "activity_event"; entry: ActivityEntry }
  | { type: "ping" }
  | { type: "pong" };

const READ_ONLY_OPS = new Set<DomOp["type"]>([
  "read_tree",
  "index_elements",
  "clear_hints",
  "query_selector",
  "extract_tables",
]);

export function isWriteOp(op: DomOp): boolean {
  return !READ_ONLY_OPS.has(op.type);
}

export function requiresApproval(op: DomOp, mode: ApprovalMode): boolean {
  if (mode === "auto") return false;
  if (mode === "always") return true;
  return isWriteOp(op);
}

export function describeOp(op: DomOp): string {
  const target =
    "galateaId" in op && op.galateaId
      ? `[galatea:${op.galateaId}]`
      : "selector" in op && op.selector
        ? op.selector
        : "method" in op
          ? op.method
          : "";
  return target ? `${op.type} ${target}` : op.type;
}
