import { getResultsByPosition, getVotes, escapeHtml } from "./candidates.js";

export async function renderResults(container) {
    const results = await getResultsByPosition();
    const totalBallots = getVotes().length;

    const groupsHtml = results
        .map((group) => {
            if (group.candidates.length === 0) return "";
            const topVotes = group.candidates[0]?.votes || 0;

            const rowsHtml = group.candidates
                .map((c) => {
                    const isLeading = topVotes > 0 && c.votes === topVotes;
                    return `
                        <div class="result-row">
                            <div class="result-meta">
                                <div>
                                    <strong>${escapeHtml(c.name)}</strong>
                                    <span class="party-badge">${escapeHtml(c.party)}</span>
                                    ${isLeading ? '<span class="leading-badge">Leading</span>' : ""}
                                </div>
                                <span class="result-count">${c.votes} vote${c.votes === 1 ? "" : "s"} (${c.percent}%)</span>
                            </div>
                            <div class="progress-track">
                                <div class="progress-fill" style="width: ${c.percent}%"></div>
                            </div>
                        </div>
                    `;
                })
                .join("");

            return `
                <div class="position-group">
                    <h3 class="position-title">${escapeHtml(group.position)}</h3>
                    ${rowsHtml}
                </div>
            `;
        })
        .join("");

    container.innerHTML = `
        <div class="portal-card">
            <div class="results-header">
                <div>
                    <h2>Live Election Results</h2>
                    <p class="portal-subtitle">Unofficial tally decrypted and counted automatically from cast ballots.</p>
                </div>
                <div class="ballot-counter">
                    <strong>${totalBallots}</strong>
                    <span>Total Ballots Cast</span>
                </div>
            </div>
            ${groupsHtml || "<p>No results to display yet.</p>"}
        </div>
    `;
}