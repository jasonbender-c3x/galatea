import type { ActivityEntry, DomOp } from "@galatea/protocol";

const connDot = document.getElementById("conn-dot")!;
const haltBtn = document.getElementById("halt-btn") as HTMLButtonElement;
const nodeUrlInput = document.getElementById("node-url") as HTMLInputElement;
const tokenInput = document.getElementById("token-input") as HTMLInputElement;
const approvalSelect = document.getElementById("approval-mode") as HTMLSelectElement;
const opJson = document.getElementById("op-json") as HTMLTextAreaElement;
const opOutput = document.getElementById("op-output")!;
const approvalsCard = document.getElementById("approvals-card")!;
const approvalsList = document.getElementById("approvals-list")!;
const activityList = document.getElementById("activity-list")!;

let currentHalted = false;

function renderState(state: any) {
  if (!state) return;
  connDot.classList.toggle("ok", Boolean(state.connected));
  currentHalted = Boolean(state.halted);
  haltBtn.textContent = currentHalted ? "Resume Agent" : "Halt (Esc)";
  if (state.nodeUrl && !nodeUrlInput.value) nodeUrlInput.value = state.nodeUrl;
  if (state.pairingToken && !tokenInput.value) tokenInput.value = state.pairingToken;
  if (state.approvalMode) approvalSelect.value = state.approvalMode;

  const pending = state.pendingApprovals || [];
  approvalsCard.style.display = pending.length ? "block" : "none";
  approvalsList.innerHTML = "";
  for (const item of pending) {
    const row = document.createElement("div");
    row.className = "act-item";
    const span = document.createElement("span");
    span.textContent = item.description;
    row.append(span);
    const actions = document.createElement("div");
    actions.className = "row";
    const ok = document.createElement("button");
    ok.className = "btn primary";
    ok.textContent = "Approve";
    ok.onclick = () => chrome.runtime.sendMessage({ type: "galatea:approval_decision", id: item.id, approved: true });
    const no = document.createElement("button");
    no.className = "btn danger";
    no.textContent = "Deny";
    no.onclick = () => chrome.runtime.sendMessage({ type: "galatea:approval_decision", id: item.id, approved: false });
    actions.append(ok, no);
    row.append(actions);
    approvalsList.append(row);
  }

  activityList.innerHTML = "";
  for (const entry of (state.activityLog || []) as ActivityEntry[]) {
    const row = document.createElement("div");
    row.className = "act-item";
    const label = document.createElement("span");
    label.textContent = `[${entry.status}] ${entry.summary}`;
    row.append(label);
    if (entry.rollbackId) {
      const undo = document.createElement("button");
      undo.className = "btn";
      undo.textContent = "Undo";
      undo.onclick = () => void runOp({ type: "rollback", rollbackId: entry.rollbackId });
      row.append(undo);
    }
    activityList.append(row);
  }
}

async function runOp(op: DomOp) {
  opOutput.textContent = "Running...";
  const res = await chrome.runtime.sendMessage({ type: "galatea:run_op", op, bypassApproval: true });
  opOutput.textContent = JSON.stringify(res, null, 2);
}

document.getElementById("save-connect")!.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({
    type: "galatea:save_config",
    nodeUrl: nodeUrlInput.value.trim(),
    pairingToken: tokenInput.value.trim(),
    approvalMode: approvalSelect.value,
  });
});

haltBtn.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "galatea:set_halted", halted: !currentHalted });
});

document.getElementById("add-group-btn")!.addEventListener("click", () => {
  void chrome.runtime.sendMessage({ type: "galatea:add_active_to_group" });
});

document.getElementById("new-tab-btn")!.addEventListener("click", () => {
  void chrome.runtime.sendMessage({ type: "galatea:new_group_tab" });
});

document.getElementById("act-read")!.addEventListener("click", () => void runOp({ type: "read_tree", maxDepth: 6, includeShadowDom: true }));
document.getElementById("act-hints")!.addEventListener("click", () => void runOp({ type: "index_elements", showHints: true }));
document.getElementById("act-clear-hints")!.addEventListener("click", () => void runOp({ type: "clear_hints" }));
document.getElementById("act-tables")!.addEventListener("click", () => void runOp({ type: "extract_tables" }));
document.getElementById("act-undo")!.addEventListener("click", () => void runOp({ type: "rollback" }));

document.getElementById("run-op-btn")!.addEventListener("click", () => {
  try {
    const op = JSON.parse(opJson.value) as DomOp;
    void runOp(op);
  } catch (err: any) {
    opOutput.textContent = `Invalid JSON: ${err?.message ?? err}`;
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "galatea:state_update") renderState(msg);
});

chrome.runtime.sendMessage({ type: "galatea:get_state" }).then(renderState);
