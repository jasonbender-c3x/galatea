(() => {
  if (window.__galateaPageReaderLoaded) return;
  window.__galateaPageReaderLoaded = true;

  function extractReadableChunks() {
    const selection = window.getSelection()?.toString().trim();
    if (selection && selection.length > 10) {
      return splitIntoSentences(selection);
    }

    const root =
      document.querySelector("article") ||
      document.querySelector("main") ||
      document.querySelector('[role="main"]') ||
      document.body;

    const clone = root.cloneNode(true);
    clone
      .querySelectorAll("nav, header, footer, aside, script, style, noscript, [aria-hidden='true']")
      .forEach((el) => el.remove());

    const rawText = (clone.innerText || "").replace(/\s+/g, " ").trim();
    return splitIntoSentences(rawText);
  }

  function splitIntoSentences(text) {
    if (!text) return [];
    const matches = text.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [text];
    return matches.map((s) => s.trim()).filter((s) => s.length > 0);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === "EXTRACT_PAGE") {
      sendResponse({
        title: document.title,
        url: location.href,
        chunks: extractReadableChunks()
      });
    }
  });
})();
