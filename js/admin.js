import * as S from "./store.js";
import { esc, statusPill, toast } from "./ui.js";
import { turnoutBar } from "./dashboard.js";
import { positionBlock } from "./results.js";

export function adminHome(main, ctx) {
    const d = S.get();
    const acts = { upcoming: [["open", "Open voting", "gold"]], open: [["closed", "Close voting", "gold"]], closed: [["open", "Reopen voting", "ghost"], ["reset", "Reset election", "danger"]] }[d.status];
    main.innerHTML = `
      <p class="eyebrow">${esc(d.title)} ${statusPill(d.status)}</p>
      <section class="hero"><div><h1>Election control</h1>
        <p>${{ upcoming: "Check the candidate list, then open voting when you're ready.", open: "Students can vote now. Candidates are locked until you close voting.", closed: "Voting is closed. Final results are visible to all students." }[d.status]}</p></div>
        <div class="actions">${acts.map(([a, l, c]) => `<button class="btn ${c}" data-act="${a}">${l}</button>`).join("")}</div></section>
      <section class="split"><div><h2>Turnout</h2>${turnoutBar()}</div>
        <div><h2>Registered</h2><ul class="plain"><li><span>Voters</span><b>${d.users.filter(u => u.role === "voter").length}</b></li>
        <li><span>Positions</span><b>${d.positions.length}</b></li><li><span>Candidates</span><b>${d.positions.reduce((a, p) => a + p.candidates.length, 0)}</b></li></ul></div></section>
      <h2>Live count</h2><div class="grid">${S.tally().map(positionBlock).join("")}</div>`;
    main.onclick = e => {
        const b = e.target.closest("[data-act]");
        if (!b) return;
        const a = b.dataset.act;
        if (a === "closed" && !confirm("Close voting? Students will no longer be able to vote.")) return;
        if (a === "reset" && !confirm("Reset the election? This deletes every ballot and cannot be undone.")) return;
        a === "reset" ? S.reset() : S.setStatus(a);
        toast(a === "open" ? "Voting is open" : a === "closed" ? "Voting is closed" : "Election reset");
        ctx.refresh();
    };
}

export function adminVoters(main) {
    const d = S.get(), voters = d.users.filter(u => u.role === "voter");
    const rows = q => voters.filter(v => (v.name + v.id).toLowerCase().includes(q.toLowerCase()))
        .map(v => `<tr><td>${esc(v.id)}</td><td>${esc(v.name)}</td><td><span class="pill ${S.hasVoted(v.id) ? "open" : "upcoming"}">${S.hasVoted(v.id) ? "Voted" : "Not yet"}</span></td></tr>`).join("")
        || `<tr><td colspan="3">No student matches that search.</td></tr>`;
    main.innerHTML = `<h1>Voters</h1><p class="lead-in">See who has voted. Individual choices are never shown.</p>
      <input id="q" type="search" placeholder="Search by name or student ID" aria-label="Search voters">
      <div class="scroll"><table><thead><tr><th>Student ID</th><th>Name</th><th>Status</th></tr></thead><tbody id="tb">${rows("")}</tbody></table></div>`;
    main.querySelector("#q").oninput = e => { main.querySelector("#tb").innerHTML = rows(e.target.value); };
}
