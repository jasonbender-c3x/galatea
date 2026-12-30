import {
  describeOp,
  requiresApproval,
  type ActivityEntry,
  type ApprovalMode,
  type DomOp,
  type DomOpResult,
  type TabInfo,
  type WsMessage,
} from "@galatea/protocol";

interface PendingApproval {
  id: string;
  tabId: number;
  url: string;
  op: DomOp;
  resolve: (approved: boolean) => void;
}

let ws: WebSocket | null = null;
let connected = false;
let halted = false;
let galateaGroupId: number | null = null;
let approvalMode: ApprovalMode = "writes";
let nodeUrl = "ws://localhost:5177/ws";
let pairingToken = "";
const activityLog: ActivityEntry[] = [];
const pendingApprovals = new Map<string, PendingApproval>();

async function loadConfig() {
  const stored = await chrome.storage.local.get([
    "galatea_node_url",
    "galatea_token",
    "galatea_approval_mode",
    "galatea_activity_log",
  ]);
  if (stored.galatea_node_url) nodeUrl = stored.galatea_node_url;
  if (stored.galatea_token) pairingToken = stored.galatea_token;
  if (stored.galatea_approval_mode) approvalMode = stored.galatea_approval_mode;
  if (Array.isArray(stored.galatea_activity_log)) {
    activityLog.splice(0, activityLog.length, ...stored.galatea_activity_log.slice(0, 200));
  }
}

function broadcastState() {
  chrome.runtime
    .sendMessage({
      type: "galatea:state_update",
      connected,
      halted,
      approvalMode,
      galateaGroupId,
      pendingApprovals: Array.from(pendingApprovals.values()).map(({ id, tabId, url, op }) => ({
        id,
        tabId,
        url,
        op,
        description: describeOp(op),
      })),
      activityLog: activityLog.slice(0, 100),
    })
    .catch(() => {});
}

function addActivity(entry: ActivityEntry) {
  activityLog.unshift(entry);
  if (activityLog.length > 200) activityLog.length = 200;
  chrome.storage.local.set({ galatea_activity_log: activityLog }).catch(() => {});
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "activity_event", entry } satisfies WsMessage));
  }
  broadcastState();
}

async function syncTabState() {
  const allTabs = await chrome.tabs.query({});
  const tabs: TabInfo[] = allTabs
    .filter((t): t is chrome.tabs.Tab & { id: number } => typeof t.id === "number")
    .map((t) => ({
      id: t.id,
      title: t.title || "",
      url: t.url || "",
      active: Boolean(t.active),
      inGalateaGroup: galateaGroupId !== null && t.groupId === galateaGroupId,
    }));
  const active = tabs.find((t) => t.active);
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(
      JSON.stringify({
        type: "tab_state",
        tabs,
        activeTabId: active?.id,
        halted,
      } satisfies WsMessage),
    );
  }
}

async function addTabToGalateaGroup(tabId: number): Promise<number> {
  const groupId =
    galateaGroupId !== null
      ? await chrome.tabs.group({ tabIds: tabId, groupId: galateaGroupId }).catch(() => chrome.tabs.group({ tabIds: tabId }))
      : await chrome.tabs.group({ tabIds: tabId });
  galateaGroupId = groupId;
  await chrome.tabGroups.update(groupId, { title: "Galatea", color: "purple" }).catch(() => {});
  await syncTabState();
  broadcastState();
  return groupId;
}

async function runCdpCommand(tabId: number, method: string, params?: Record<string, unknown>): Promise<DomOpResult> {
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, "1.3").catch(() => {});
    const data = await chrome.debugger.sendCommand(target, method, params || {});
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

async function executeOnTab(op: DomOp, requestedTabId?: number, bypassApproval = false): Promise<DomOpResult> {
  if (halted && op.type !== "rollback" && op.type !== "clear_hints") {
    return { ok: false, error: "Galatea is halted (user takeover active). Click Resume in the side panel." };
  }

  let tabId = requestedTabId;
  if (tabId === undefined) {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabId = active?.id;
  }
  if (tabId === undefined) return { ok: false, error: "No active tab found" };
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const url = tab?.url || "";

  if (!bypassApproval && requiresApproval(op, approvalMode)) {
    const approvalId = `apr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const approved = await new Promise<boolean>((resolve) => {
      pendingApprovals.set(approvalId, { id: approvalId, tabId: tabId!, url, op, resolve });
      broadcastState();
    });
    pendingApprovals.delete(approvalId);
    if (!approved) {
      addActivity({
        id: `act_${Date.now()}`,
        timestamp: new Date().toISOString(),
        tabId,
        url,
        opType: op.type,
        status: "denied",
        summary: `Denied: ${describeOp(op)}`,
      });
      return { ok: false, error: "Denied by user" };
    }
  }

  const result: DomOpResult =
    op.type === "cdp_command"
      ? await runCdpCommand(tabId, op.method, op.params)
      : await chrome.tabs
          .sendMessage(tabId, { type: "galatea:dom_op", op })
          .catch((err: any) => ({ ok: false, error: err?.message ?? String(err) }));

  addActivity({
    id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    timestamp: new Date().toISOString(),
    tabId,
    url,
    opType: op.type,
    status: result.ok ? (op.type === "rollback" ? "rolled_back" : "executed") : "failed",
    summary: describeOp(op),
    rollbackId: result.rollbackId,
    error: result.error,
  });
  return result;
}

function connectNode() {
  if (ws) {
    try { ws.close(); } catch {}
    ws = null;
  }
  connected = false;
  broadcastState();
  if (!pairingToken) return;

  try {
    const socket = new WebSocket(`${nodeUrl}?token=${encodeURIComponent(pairingToken)}`);
    ws = socket;
    socket.onopen = () => {
      connected = true;
      broadcastState();
      void syncTabState();
    };
    socket.onmessage = async (event) => {
      let msg: WsMessage;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.type === "dom_request") {
        const result = await executeOnTab(msg.op, msg.tabId, false);
        socket.send(JSON.stringify({ type: "dom_response", requestId: msg.requestId, result } satisfies WsMessage));
      }
    };
    socket.onclose = () => {
      connected = false;
      broadcastState();
    };
  } catch {
    connected = false;
    broadcastState();
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "galatea-read-dom", title: "Galatea: Read DOM Tree", contexts: ["all"] });
    chrome.contextMenus.create({ id: "galatea-index-hints", title: "Galatea: Index & Show Element Hints", contexts: ["all"] });
    chrome.contextMenus.create({ id: "galatea-extract-tables", title: "Galatea: Extract Tables", contexts: ["all"] });
    chrome.contextMenus.create({ id: "galatea-add-group", title: "Galatea: Add Tab to Galatea Group", contexts: ["all"] });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === "galatea-add-group") {
    await addTabToGalateaGroup(tab.id);
  } else if (info.menuItemId === "galatea-read-dom") {
    await executeOnTab({ type: "read_tree" }, tab.id, true);
  } else if (info.menuItemId === "galatea-index-hints") {
    await executeOnTab({ type: "index_elements", showHints: true }, tab.id, true);
  } else if (info.menuItemId === "galatea-extract-tables") {
    await executeOnTab({ type: "extract_tables" }, tab.id, true);
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (galateaGroupId !== null && changeInfo.groupId !== undefined && changeInfo.groupId === -1) {
    halted = true;
    addActivity({
      id: `act_${Date.now()}`,
      timestamp: new Date().toISOString(),
      tabId,
      opType: "takeover",
      status: "halted",
      summary: "Halted: tab removed from Galatea group",
    });
  }
  void syncTabState();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg?.type === "galatea:get_state") {
      sendResponse({
        connected,
        halted,
        approvalMode,
        nodeUrl,
        pairingToken,
        galateaGroupId,
        pendingApprovals: Array.from(pendingApprovals.values()).map(({ id, tabId, url, op }) => ({
          id,
          tabId,
          url,
          op,
          description: describeOp(op),
        })),
        activityLog: activityLog.slice(0, 100),
      });
    } else if (msg?.type === "galatea:save_config") {
      nodeUrl = msg.nodeUrl || nodeUrl;
      pairingToken = msg.pairingToken ?? pairingToken;
      approvalMode = msg.approvalMode || approvalMode;
      await chrome.storage.local.set({
        galatea_node_url: nodeUrl,
        galatea_token: pairingToken,
        galatea_approval_mode: approvalMode,
      });
      connectNode();
      sendResponse({ ok: true });
    } else if (msg?.type === "galatea:run_op") {
      const result = await executeOnTab(msg.op as DomOp, msg.tabId, Boolean(msg.bypassApproval));
      sendResponse(result);
    } else if (msg?.type === "galatea:approval_decision") {
      const pending = pendingApprovals.get(msg.id);
      if (pending) pending.resolve(Boolean(msg.approved));
      sendResponse({ ok: true });
    } else if (msg?.type === "galatea:user_takeover") {
      halted = true;
      addActivity({
        id: `act_${Date.now()}`,
        timestamp: new Date().toISOString(),
        tabId: sender.tab?.id,
        url: sender.tab?.url,
        opType: "takeover",
        status: "halted",
        summary: `Halted: ${msg.reason || "User takeover"}`,
      });
      sendResponse({ ok: true });
    } else if (msg?.type === "galatea:set_halted") {
      halted = Boolean(msg.halted);
      broadcastState();
      await syncTabState();
      sendResponse({ ok: true });
    } else if (msg?.type === "galatea:add_active_to_group") {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (active?.id) await addTabToGalateaGroup(active.id);
      sendResponse({ ok: true });
    } else if (msg?.type === "galatea:new_group_tab") {
      const created = await chrome.tabs.create({ url: msg.url || "https://gemini.google.com/" });
      if (created.id) await addTabToGalateaGroup(created.id);
      sendResponse({ ok: true });
    } else if (msg?.type === "galatea:dom_mutation") {
      if (ws && ws.readyState === WebSocket.OPEN && sender.tab?.id) {
        ws.send(
          JSON.stringify({
            type: "dom_mutation",
            tabId: sender.tab.id,
            url: msg.url,
            summary: msg.summary,
            count: msg.count,
            timestamp: msg.timestamp,
          } satisfies WsMessage),
        );
      }
      sendResponse({ ok: true });
    }
  })();
  return true;
});

loadConfig().then(connectNode);
