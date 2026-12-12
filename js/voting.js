import {
    POSITIONS,
    getCandidates,
    hasUserVoted,
    submitBallot,
    escapeHtml
} from "./candidates.js";
import { getElectionVotingState } from "./supabase.js";

export async function renderVoting(container, user, onViewResults) {
    const votingState = await getElectionVotingState();
    if (await hasUserVoted(user.id)) {
        container.innerHTML = `
            <div class="portal-card center-card">
                <i class="fa-solid fa-circle-check success-icon"></i>
                <h2>Your Vote Has Been Recorded</h2>
                <p class="portal-subtitle">
                    Thank you for participating in ${escapeHtml(votingState.electionName)}, ${escapeHtml(user.fullName)}.
                    Your ballot is protected with AES-256-GCM encryption and locked to one vote per Student ID.
                </p>
                ${
                    votingState.votingOpen
                        ? ""
                        : `<p class="status-badge status-danger">${
                              votingState.closedAt
                                  ? "Voting has ended for this election."
                                  : "The next election is being prepared; voting has not opened."
                          }</p>`
                }
                <button id="goToResultsBtn" class="btn-primary">
                    <i class="fa-solid fa-chart-bar"></i> View Live Results
                </button>
            </div>
        `;

        document
            .getElementById("goToResultsBtn")
            .addEventListener("click", () => onViewResults());
        return;
    }

    if (!votingState.votingOpen) {
        const isElectionClosed = Boolean(votingState.closedAt);
        container.innerHTML = `
            <div class="portal-card center-card">
                <i class="fa-solid fa-lock success-icon"></i>
                <h2>${isElectionClosed ? "Voting Is Closed" : "Voting Has Not Started"}</h2>
                <p class="portal-subtitle">
                    ${
                        isElectionClosed
                            ? `Voting for ${escapeHtml(votingState.electionName)} has ended. Check Announcements for the official final results.`
                            : `${escapeHtml(votingState.electionName)} is being prepared. The Administrator has not opened voting yet.`
                    }
                </p>
                <button id="goToResultsBtn" class="btn-primary">
                    <i class="fa-solid fa-chart-bar"></i> View Results
                </button>
            </div>
        `;
        document
            .getElementById("goToResultsBtn")
            .addEventListener("click", () => onViewResults());
        return;
    }

    const candidates = await getCandidates();
    const activePositions = POSITIONS.filter((pos) =>
        candidates.some((c) => c.position === pos)
    );

    if (activePositions.length === 0) {
        container.innerHTML = `
            <div class="portal-card">
                <h2>Ballot Not Ready</h2>
                <p class="portal-subtitle">No candidates are available to vote for yet.</p>
            </div>
        `;
        return;
    }

    const ballotHtml = activePositions
        .map((position) => {
            const list = candidates.filter((c) => c.position === position);
            const optionsHtml = list
                .map(
                    (c) => `
                    <label class="vote-option">
                        <input
                            type="radio"
                            name="pos_${escapeHtml(position)}"
                            value="${escapeHtml(c.id)}"
                            required
                        >
                        <div class="vote-option-body">
                            <strong>${escapeHtml(c.name)}</strong>
                            <span class="party-badge">${escapeHtml(c.party)}</span>
                            <small>${escapeHtml(c.platform)}</small>
                        </div>
                    </label>
                `
                )
                .join("");

            return `
                <div class="position-group">
                    <h3 class="position-title">${escapeHtml(position)} <span>(Select 1)</span></h3>
                    <div class="vote-grid">${optionsHtml}</div>
                </div>
            `;
        })
        .join("");

    container.innerHTML = `
        <div class="portal-card">
            <h2>${escapeHtml(votingState.electionName)} Official Ballot</h2>
            <p class="portal-subtitle">Choose one candidate for each position. Selections are encrypted with AES-256-GCM before saving.</p>
            <form id="ballotForm">
                ${ballotHtml}
                <div class="form-actions">
                    <button type="submit" class="btn-primary" id="submitBallotBtn">
                        <i class="fa-solid fa-lock"></i> Submit Official Ballot
                    </button>
                </div>
            </form>
        </div>
    `;

    document.getElementById("ballotForm").addEventListener("submit", async (e) => {
        e.preventDefault();

        const selections = {};
        for (const position of activePositions) {
            const checked = document.querySelector(
                `input[name="pos_${CSS.escape(position)}"]:checked`
            );
            if (!checked) {
                alert(`Please select a candidate for ${position}.`);
                return;
            }
            selections[position] = checked.value;
        }

        const confirmed = confirm(
            "Submit your official ballot? You cannot change your vote once submitted."
        );
        if (!confirmed) return;

        const btn = document.getElementById("submitBallotBtn");
        btn.disabled = true;
        btn.textContent = "Encrypting Ballot...";

        let result;
        try {
            result = await submitBallot(user.id, selections, user.studentId);
        } catch (error) {
            alert(error.message);
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-lock"></i> Encrypt & Submit Official Ballot';
            return;
        }
        if (!result.ok) {
            alert(result.message);
            btn.disabled = false;
            return;
        }

        try {
            await renderVoting(container, user, onViewResults);
        } catch (error) {
            alert(error.message);
        }
    });
}