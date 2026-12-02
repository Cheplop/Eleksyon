import * as S from "./store.js";
import { esc, pct, statusPill } from "./ui.js";
import { ballot } from "./voting.js";
import { candidatesView } from "./candidates.js";
import { resultsView } from "./results.js";
import { adminHome, adminVoters } from "./admin.js";

export const turnout = () => {
    const d = S.get(), n = d.users.filter(u => u.role === "voter").length;
    return { n, v: d.voted.length, p: pct(d.voted.length, n) };
};
export const turnoutBar = () => {
    const t = turnout();
    return `<div class="turnout"><div class="bar" role="img" aria-label="${t.p}% turnout"><i style="width:${t.p}%"></i></div>
      <p><b>${t.v}</b> of ${t.n} registered students have voted (${t.p}%)</p></div>`;
};

function voterHome(main, ctx) {
    const d = S.get(), voted = S.hasVoted(ctx.user.id);
    const [title, text, cta, to] = d.status === "open"
        ? voted ? ["You've voted", "Your ballot is in. Results appear here once voting closes.", "See candidates", "candidates"]
                : ["Your ballot is waiting", "Choose one candidate per position, review, then submit. You can only vote once.", "Fill out my ballot", "ballot"]
        : d.status === "closed" ? ["Voting has closed", "Thank you to everyone who took part.", "View results", "results"]
        : ["Voting hasn't started", "An election officer will open the ballot soon. Meanwhile, get to know the candidates.", "Meet the candidates", "candidates"];
    main.innerHTML = `
      <p class="eyebrow">${esc(d.title)} ${statusPill(d.status)}</p>
      <section class="hero"><div><h1>${title}</h1><p>${text}</p></div>
        <button class="btn gold" id="cta">${cta}</button></section>
      <section class="split">
        <div><h2>Turnout so far</h2>${turnoutBar()}</div>
        <div><h2>What's on the ballot</h2>
          <ul class="plain">${d.positions.map(p => `<li><span>${esc(p.name)}</span><span>${p.candidates.length} candidates</span></li>`).join("")}</ul></div>
      </section>`;
    main.querySelector("#cta").onclick = () => ctx.go(to);
}

export function showDashboard(app, out) {
    const u = S.me(), admin = u.role === "admin";
    const tabs = admin
        ? [["home", "Dashboard"], ["candidates", "Candidates"], ["voters", "Voters"], ["results", "Results"]]
        : [["home", "Dashboard"], ["ballot", "My ballot"], ["candidates", "Candidates"], ["results", "Results"]];
    const views = { home: admin ? adminHome : voterHome, ballot, candidates: candidatesView, results: resultsView, voters: adminVoters };
    let tab = "home";
    const ctx = { user: u, go: t => { tab = t; window.scrollTo(0, 0); draw(); }, refresh: () => draw() };
    function draw() {
        app.innerHTML = `
        <header class="top"><div class="top-in">
          <div class="brand"><img src="assets/images/ustplogo.png" alt="USTP logo">Eleksyon 2026</div>
          <nav aria-label="Main">${tabs.map(([k, l]) => `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}>${l}</button>`).join("")}</nav>
          <div class="who"><span>${esc(u.name)}<small>${admin ? "Election officer" : "Voter · " + esc(u.id)}</small></span>
            <button class="btn ghost sm" id="out">Sign out</button></div>
        </div></header>
        <main id="main"></main>`;
        app.querySelector("nav").onclick = e => { const b = e.target.closest("[data-tab]"); if (b) ctx.go(b.dataset.tab); };
        app.querySelector("#out").onclick = () => { S.logout(); out(); };
        views[tab](app.querySelector("#main"), ctx);
    }
    draw();
}
