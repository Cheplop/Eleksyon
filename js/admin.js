import { POSITIONS, getUsers, getCandidates, addCandidate, deleteCandidate, getVotes, resetVotes, escapeHtml} from "./candidates.js";
import { renderResults } from "./results.js";

export function showAdmin(app, user) {
    const studentsCount = getUsers().filter((u) => u.role === "student").length;
    const votesCount = getVotes().length;
    const candidates = getCandidates();

    const positionOptions = POSITIONS.map(
        (pos) => `<option value="${escapeHtml(pos)}">${escapeHtml(pos)}</option>`
    ).join("");

    const candidateRows = candidates
        .map(
            (c) => `
            <tr>
                <td><strong>${escapeHtml(c.name)}</strong></td>
                <td>${escapeHtml(c.position)}</td>
                <td>${escapeHtml(c.party)}</td>
                <td>
                    <button class="btn-danger delete-btn" data-id="${escapeHtml(c.id)}">
                        <i class="fa-solid fa-trash"></i> Remove
                    </button>
                </td>
            </tr>
        `
        )
        .join("");

    app.innerHTML = `
        <div class="portal-wrapper">
            <header class="portal-nav">
                <div class="portal-brand">
                    <img src="assets/images/ustplogo.png" alt="USTP Logo">
                    <div>
                        <strong>ELEKSYON 2026</strong>
                        <span>Admin Control Panel</span>
                    </div>
                </div>

                <div class="portal-user">
                    <span>
                        <i class="fa-solid fa-shield-halved"></i>
                        ${escapeHtml(user.fullName)}
                    </span>
                    <button id="adminLogoutBtn" class="btn-outline">
                        <i class="fa-solid fa-right-from-bracket"></i> Logout
                    </button>
                </div>
            </header>

            <main class="portal-main">
                <div class="stats-grid">
                    <div class="stat-card">
                        <span>Registered Students</span>
                        <strong>${studentsCount}</strong>
                    </div>
                    <div class="stat-card">
                        <span>Ballots Cast</span>
                        <strong>${votesCount}</strong>
                    </div>
                    <div class="stat-card">
                        <span>Active Candidates</span>
                        <strong>${candidates.length}</strong>
                    </div>
                </div>

                <div class="portal-card">
                    <h2>Add Candidate</h2>
                    <form id="addCandidateForm" class="admin-form">
                        <input type="text" id="candName" placeholder="Candidate Full Name" required>
                        <select id="candPosition">${positionOptions}</select>
                        <input type="text" id="candParty" placeholder="Partylist (e.g. Unity Party)" required>
                        <input type="text" id="candPlatform" placeholder="Short Platform / Advocacy" required>
                        <button type="submit" class="btn-primary">
                            <i class="fa-solid fa-plus"></i> Add Candidate
                        </button>
                    </form>
                </div>

                <div class="portal-card">
                    <div class="results-header">
                        <h2>Manage Candidates</h2>
                        <button id="resetVotesBtn" class="btn-danger">
                            <i class="fa-solid fa-rotate-left"></i> Reset All Votes
                        </button>
                    </div>
                    <div class="table-wrap">
                        <table class="admin-table">
                            <thead>
                                <tr>
                                    <th>Name</th>
                                    <th>Position</th>
                                    <th>Partylist</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${candidateRows || '<tr><td colspan="4">No candidates yet.</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div id="adminResultsContainer"></div>
            </main>
        </div>
    `;

    renderResults(document.getElementById("adminResultsContainer"));

    document.getElementById("addCandidateForm").addEventListener("submit", (e) => {
        e.preventDefault();
        addCandidate({
            name: document.getElementById("candName").value,
            position: document.getElementById("candPosition").value,
            party: document.getElementById("candParty").value,
            platform: document.getElementById("candPlatform").value
        });
        showAdmin(app, user);
    });

    document.querySelectorAll(".delete-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (confirm("Remove this candidate from the election?")) {
                deleteCandidate(btn.dataset.id);
                showAdmin(app, user);
            }
        });
    });

    document.getElementById("resetVotesBtn").addEventListener("click", () => {
        if (confirm("Clear all submitted votes? This cannot be undone.")) {
            resetVotes();
            showAdmin(app, user);
        }
    });

    document.getElementById("adminLogoutBtn").addEventListener("click", () => {
        sessionStorage.removeItem("eleksyon_user");
        window.dispatchEvent(new Event("eleksyon:navigate"));
    });
}