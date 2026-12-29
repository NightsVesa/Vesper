function mountNovelStrip(send, initial) {
  // Keep a minimal steady spacer (12px) so the 22px strip always fits below the composer without oscillating.
  const spacer = document.createElement("div");
  spacer.id = "codex-novel-plugin-space";
  spacer.style.cssText = "width:100%;height:12px;margin:0;flex:none;pointer-events:none";
  const legacyStyle = document.createElement("style");
  legacyStyle.textContent = "#codex-direct-novel-zone{display:none!important}";

  return mountNovelStripCore(send, initial, {
    id: "codex-novel-plugin-strip",
    findAnchor() {
      const cards = Array.from(document.querySelectorAll("[data-composer-surface-variant]"))
        .filter(el => el.getBoundingClientRect().width > 160 &&
          el.querySelector('.ProseMirror[contenteditable="true"]') && !el.closest('[role="dialog"]'));
      return cards.length === 1 ? cards[0] : null;
    },
    beforePosition(card, { hide }) {
      const old = document.getElementById("codex-direct-novel-zone");
      if (!card || (old && !legacyStyle.isConnected &&
          (old.dataset.active || old.querySelector("input")?.value))) {
        hide();
        spacer.remove();
        legacyStyle.remove();
        return old && card ? "legacy-busy" : false;
      }
      if (old && !legacyStyle.isConnected) document.head.append(legacyStyle);
      const after = card.nextElementSibling === old && old ? old : card;
      if (after.nextElementSibling !== spacer) after.after(spacer);
    },
    checkBounds(r) {
      return r.width >= 160 && r.bottom >= 0 && r.bottom + 23 <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth;
    },
    onDispose() {
      spacer.remove();
      legacyStyle.remove();
    },
  });
}
