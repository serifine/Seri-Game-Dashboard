// Optional niceties. Everything works without JavaScript.
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-copy]");
  if (!btn) return;
  try {
    await navigator.clipboard.writeText(btn.dataset.copy);
    const old = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => (btn.textContent = old), 1500);
  } catch {
    /* clipboard needs https or localhost; the text is still selectable */
  }
});

document.addEventListener("submit", (e) => {
  const danger = e.target.querySelector("button.danger");
  if (danger && !confirm("Are you sure? This can't be undone.")) e.preventDefault();
});

// Reveal passwords on click.
document.addEventListener("click", (e) => {
  const s = e.target.closest("code.secret");
  if (s) s.classList.toggle("revealed");
});
