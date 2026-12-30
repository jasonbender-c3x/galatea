import type { DomOp } from "@galatea/protocol";
import { executeDomOp, type RollbackRecord } from "./dom-engine";

const rollbackStack: RollbackRecord[] = [];
let mutationCount = 0;
let mutationTimer: number | null = null;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "galatea:dom_op") {
    const result = executeDomOp(document, message.op as DomOp, rollbackStack);
    sendResponse(result);
    return true;
  }
  return false;
});

window.addEventListener(
  "keydown",
  (event) => {
    if (event.key === "Escape") {
      chrome.runtime.sendMessage({ type: "galatea:user_takeover", reason: "Escape pressed" }).catch(() => {});
    }
  },
  true,
);

const observer = new MutationObserver((records) => {
  mutationCount += records.length;
  if (mutationTimer !== null) return;
  mutationTimer = window.setTimeout(() => {
    const count = mutationCount;
    mutationCount = 0;
    mutationTimer = null;
    chrome.runtime
      .sendMessage({
        type: "galatea:dom_mutation",
        url: location.href,
        count,
        summary: `${count} DOM mutation(s) on ${location.hostname}`,
        timestamp: new Date().toISOString(),
      })
      .catch(() => {});
  }, 750);
});

if (document.documentElement) {
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
  });
}
