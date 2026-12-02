import * as S from "./store.js";
import { esc, pct } from "./ui.js";
import { turnoutBar } from "./dashboard.js";

export function positionBlock(p) {
    const top = Math.max(...p.candidates.map(c => c.votes));
    return `<section class="card"><h3>${esc(p.name)}</h3>
      ${p.candidates.map(c => `<div class="row ${c.votes === top && top > 0 ? "lead" : ""}">
        <div class="row-top"><span>${esc(c.name)} <small>${esc(c.party)}</small></span><b>${c.votes} <small>${pct(c.votes, p.total)}%</small></b></div>
        <div class="bar"><i style="width:${pct(c.votes, p.total)}%"></i></div></div>`).join("") || "<p>No candidates yet.</p>"}
      </section>`;
}

export function resultsView(main, ctx) {
    const d = S.get(), admin = ctx.user.role === "admin";
    if (!admin && d.status !== "closed") {
        main.innerHTML = `<h1>Results</h1><div class="empty"><h2>Results are released when voting closes</h2><p>Counts stay hidden while voting is open so nobody is swayed by a partial tally.</p>${turnoutBar()}</div>`;
        return;
    }
    main.innerHTML = `<h1>Results</h1><p class="lead-in">${admin && d.status !== "closed" ? "Live count. Visible to officers only until voting closes." : "Final count."}</p>
      <div class="grid">${S.tally().map(positionBlock).join("")}</div>`;
}
