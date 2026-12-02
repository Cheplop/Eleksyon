export const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const initials = n => n.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();
export const pct = (n, t) => (t ? Math.round((n / t) * 100) : 0);
export const statusPill = s => `<span class="pill ${s}">${{ open: "Voting open", closed: "Voting closed", upcoming: "Not yet open" }[s]}</span>`;
export function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    t.textContent = msg;
    document.body.append(t);
    setTimeout(() => t.remove(), 2600);
}
