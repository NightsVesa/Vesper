function mountNovelStrip(send, initial) {
  return mountNovelStripCore(send, initial, {
    id: "stealth-novel-composer",
    findAnchor() {
      const candidates = Array.from(document.querySelectorAll(".agy-composer-footer"))
        .filter(el => el.getBoundingClientRect().width > 160 &&
          el.parentElement?.querySelector('[data-lexical-editor="true"]'));
      return candidates.length === 1 ? candidates[0].parentElement.parentElement : null;
    },
    checkBounds(r) {
      return r.bottom >= 0 && r.bottom + 23 <= innerHeight && r.left >= 0 && r.right <= innerWidth;
    },
  });
}
