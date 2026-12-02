import * as S from "./store.js";
import { esc, initials, toast } from "./ui.js";

export function candidatesView(main, ctx) {
    const d = S.get(), admin = ctx.user.role === "admin", edit = admin && d.status !== "open";
    main.innerHTML = `<h1>Candidates</h1>
      <p class="lead-in">${admin ? (edit ? "Add or remove candidates before voting opens." : "The slate is locked while voting is open.") : "Read each platform before you vote."}</p>
      ${d.positions.map(p => `<section class="pos"><h2>${esc(p.name)}</h2>
        <div class="grid">${p.candidates.map(c => `<article class="cand"><span class="av">${initials(c.name)}</span>
          <div><h3>${esc(c.name)}</h3><small>${esc(c.party)} · ${esc(c.course)}</small><p>${esc(c.plat)}</p>
          ${edit ? `<button class="btn danger sm" data-rm="${p.id}|${c.id}">Remove</button>` : ""}</div></article>`).join("") || `<p>No candidates yet.</p>`}</div>
        ${edit ? `<details><summary class="btn ghost sm">Add candidate</summary>
          <form class="inline" data-pos="${p.id}"><input name="name" placeholder="Full name" required aria-label="Full name">
          <input name="party" placeholder="Party or Independent" required aria-label="Party"><input name="course" placeholder="Course and year" required aria-label="Course and year">
          <input name="plat" placeholder="One-line platform" required aria-label="Platform"><button class="btn sm">Save candidate</button></form></details>` : ""}
      </section>`).join("")}
      ${edit ? `<form class="inline newpos" id="np"><input name="n" placeholder="New position, e.g. Treasurer" required aria-label="Position name"><button class="btn sm">Add position</button></form>` : ""}`;
    main.onclick = e => {
        const b = e.target.closest("[data-rm]");
        if (b) { const [p, c] = b.dataset.rm.split("|"); S.removeCandidate(p, c); toast("Candidate removed"); ctx.refresh(); }
    };
    main.onsubmit = e => {
        e.preventDefault();
        const f = e.target, v = Object.fromEntries(new FormData(f));
        if (f.id === "np") S.addPosition(v.n.trim());
        else S.addCandidate(f.dataset.pos, { name: v.name.trim(), party: v.party.trim(), course: v.course.trim(), plat: v.plat.trim() });
        toast("Saved");
        ctx.refresh();
    };
}
