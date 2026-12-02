import * as S from "./store.js";
import { esc, toast } from "./ui.js";

export function ballot(main, ctx) {
    const d = S.get(), id = ctx.user.id;
    const note = (h, t) => (main.innerHTML = `<h1>My ballot</h1><div class="empty"><h2>${h}</h2><p>${t}</p></div>`);
    if (S.hasVoted(id)) return note("Ballot received", "Thanks for voting. Your choices are secret and can't be changed.");
    if (d.status !== "open") return note(d.status === "closed" ? "Voting has closed" : "Voting hasn't started", "The ballot is only available while voting is open.");
    const picks = {};
    let review = false;
    const name = (p, cid) => (cid ? d.positions.find(x => x.id === p).candidates.find(c => c.id === cid).name : "No vote (abstain)");
    const draw = () => {
        main.innerHTML = review
            ? `<h1>Review your ballot</h1><p class="lead-in">Once submitted, your ballot can't be changed.</p>
               <ul class="plain big">${d.positions.map(p => `<li><span>${esc(p.name)}</span><b>${esc(name(p.id, picks[p.id]))}</b></li>`).join("")}</ul>
               <div class="actions"><button class="btn ghost" id="back">Go back and edit</button><button class="btn gold" id="send">Submit ballot</button></div>`
            : `<h1>My ballot</h1><p class="lead-in">Pick one candidate for each position. Skip a position to abstain.</p>
               <form id="bf">${d.positions.map(p => `
                 <fieldset><legend>${esc(p.name)}</legend>
                 ${p.candidates.map(c => `<label class="opt"><input type="radio" name="${p.id}" value="${c.id}" ${picks[p.id] === c.id ? "checked" : ""}>
                    <span class="bubble"></span><span><b>${esc(c.name)}</b><small>${esc(c.party)} · ${esc(c.course)}</small></span></label>`).join("")}
                 </fieldset>`).join("")}
               <div class="actions"><button class="btn" type="submit">Review ballot</button></div></form>`;
        if (review) {
            main.querySelector("#back").onclick = () => { review = false; draw(); };
            main.querySelector("#send").onclick = () => {
                if (S.cast(id, picks)) { toast("Ballot submitted. Thank you for voting!"); ctx.refresh(); }
            };
        } else {
            main.querySelector("#bf").onchange = e => { picks[e.target.name] = e.target.value; };
            main.querySelector("#bf").onsubmit = e => { e.preventDefault(); review = true; window.scrollTo(0, 0); draw(); };
        }
    };
    draw();
}
