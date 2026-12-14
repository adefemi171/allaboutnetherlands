// Touch feedback is optional, local to this device and shared by the two games.
const preference = "nl.haptics";
const patterns = {
  tap: 9, brake: 22, select: 14, kerb: 17,
  impact: [32, 34, 20], arrival: [14, 65, 14],
};

export function feedback(root: HTMLElement) {
  const toggle = root.querySelector<HTMLInputElement>("[data-vibration]")!;
  const supported = typeof navigator.vibrate === "function" && matchMedia("(any-pointer: coarse)").matches;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let enabled = true;
  try { enabled = localStorage.getItem(preference) !== "off"; } catch { /* Session only. */ }
  let last = -Infinity;
  function pulse(kind: keyof typeof patterns) {
    if (!supported || !enabled || reduced.matches || document.hidden) return;
    const now = performance.now();
    if (now - last < 65) return;
    try {
      if (navigator.vibrate(patterns[kind])) last = now;
    } catch { /* A device policy may disable vibration. */ }
  }
  function sync() {
    toggle.parentElement!.hidden = !supported || reduced.matches;
    toggle.checked = enabled;
    if (reduced.matches) stop();
  }
  sync();
  reduced.addEventListener("change", sync);
  toggle.addEventListener("change", () => {
    enabled = toggle.checked;
    try { localStorage.setItem(preference, enabled ? "on" : "off"); } catch { /* Session only. */ }
    if (enabled) pulse("select");
    else stop();
  });
  function stop() {
    if (performance.now() - last < 200) {
      last = -Infinity;
      try { navigator.vibrate(0); } catch { /* Already stopped. */ }
    }
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  return pulse;
}
