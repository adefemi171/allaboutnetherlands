// Subscribe and request a replacement preferences link through the same form.
const forms = document.querySelectorAll<HTMLFormElement>("[data-subscribe]");
let checked = false;
async function deliveryStatus() {
  if (checked || import.meta.env.DEV) return;
  checked = true;
  try {
    const response = await fetch("/api/newsletter/status", { signal: AbortSignal.timeout(5000) });
    if (response.ok && (await response.json()).pending) {
      forms.forEach(form => { form.querySelector<HTMLElement>("[data-delivery-pending]")!.hidden = false; });
    }
  } catch { /* The form also offers a mail link if the worker is offline. */ }
}
if (location.pathname.startsWith("/newsletter")) void deliveryStatus();
forms.forEach(form => {
  form.addEventListener("focusin", deliveryStatus, {once:true});
  const email = form.querySelector<HTMLInputElement>('[name="email"]')!;
  const button = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const note = form.querySelector<HTMLElement>("[data-subscribe-note]")!;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled || !email.reportValidity()) return;
    const address = email.value.trim();
    const label = button.textContent;
    button.disabled = true;
    button.textContent = "Sending…";
    note.classList.remove("is-error", "is-done");
    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: address, _gotcha: new FormData(form).get("_gotcha") }),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!result.ok) throw new Error();
      form.reset();
      note.classList.add("is-done");
      note.textContent = result.preview ? "Preview only. No email was sent."
        : result.pending ? "Request saved. Email delivery is being set up. You’ll need to confirm before receiving any editions. If no email arrives within 14 days, please sign up again."
        : "Check your inbox for a link to confirm or manage your subscription. If you just requested one, use the most recent email.";
    } catch {
      note.classList.add("is-error");
      note.textContent = "We couldn’t save your request. Try again later or ";
      const link = document.createElement("a");
      link.href = "mailto:hello@runeward.io?subject=Newsletter%3A%20sign%20me%20up&body=" +
        encodeURIComponent(`Please add ${address} to the All About Netherlands newsletter.`);
      link.textContent = "request signup by email.";
      note.append(link);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
});
export {};
