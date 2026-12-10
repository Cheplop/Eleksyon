import { getResultsByPosition, escapeHtml } from "./candidates.js";
import { getElectionBallotCount, getPublishedElectionResults } from "./supabase.js";

export async function renderResults(container) {
    const results = await getResultsByPosition();
    const [totalBallots, published] = await Promise.all([
        getElectionBallotCount(),
        getPublishedElectionResults()
    ]);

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
                                    ${c.active ? "" : '<span class="status-badge status-muted">Withdrawn</span>'}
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
                    <h2>Published Election Results</h2>
                    <p class="portal-subtitle">
                        ${published.published_at
                            ? `Tally published ${escapeHtml(new Date(published.published_at).toLocaleString())} from ${published.ballot_count} ballot(s); ${totalBallots} ballot(s) have been submitted.`
                            : totalBallots > 0
                                ? `${totalBallots} ballot(s) are stored encrypted. Waiting for an Administrator to unlock the private key and publish the tally.`
                                : "No ballots have been submitted yet."}
                    </p>
                </div>
                <div class="ballot-counter">
                    <strong>${published.published_at ? published.ballot_count : totalBallots}</strong>
                    <span>${published.published_at ? "Ballots in Published Tally" : "Total Ballots Cast"}</span>
                </div>
            </div>
            ${published.published_at
                ? groupsHtml || "<p>No results to display yet.</p>"
                : '<p class="portal-subtitle">Vote totals are hidden until an Administrator decrypts and publishes the encrypted ballots.</p>'}
        </div>
    `;
}