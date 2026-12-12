import {POSITIONS,SESSION_KEY,getCandidates,addCandidate,deleteCandidate,getVotes,resetVotes,getAuditLogs,
    getIntrusionAlerts,dismissIntrusionAlert,getLockouts,unlockUserAccount,exportBackupData,restoreBackupData,escapeHtml,addAuditLog,
    migrateLegacyIntrusionAlerts,migrateLegacyElectionCandidates,decryptAndPublishElectionResults,
    getResultsByPosition,unlockElectionPrivateKeyFromFile} from "./candidates.js";
import { renderResults } from "./results.js";
import { renderAnnouncements } from "./announcements.js";
import {
    approveProfile,
    getElectionBallotCount,
    getElectionPublicKey,
    getElectionVotingState,
    getElectionArchives,
    closeElectionVoting,
    startElectionVoting,
    startNextElection,
    publishFinalElectionAnnouncement,
    getPublishedElectionResults,
    getProfiles,
    getSupabaseClient,
    getSubmittedVoterIds,
    installElectionPublicKey,
    removeAnnouncementsSubscription,
    removeIntrusionAlertsSubscription,
    subscribeToAnnouncements,
    subscribeToIntrusionAlerts,
    removeElectionRealtimeSubscription,
    subscribeToElectionTallyChanges,
    subscribeToPublishedElectionResults
} from "./supabase.js";
import {
    clearElectionPrivateKey,
    generateElectionKeyPair,
    hasUnlockedElectionPrivateKey
} from "./ballot-crypto.js";
import { stopSessionTimeout } from "./session-timeout.js";

let intrusionAlertsChannel;
let announcementsChannel;
let electionTallyChannel;
let publishedResultsChannel;
let electionTallyRunning = false;
let electionTallyQueued = false;
let electionTallyMonitor;
let resultsRefreshMonitor;

function refreshVisibleResults(app) {
    const container = app.querySelector(
        "#staffResultsContainer, #adminResultsContainer, #adminPublishedResults"
    );
    if (container) {
        renderResults(container).catch((error) => {
            container.textContent = `Unable to refresh live results: ${error.message}`;
        });
    }
}

async function checkElectionTally(user) {
    if (!hasUnlockedElectionPrivateKey()) {
        return;
    }

    try {
        const [votingState, ballotCount, published] = await Promise.all([
            getElectionVotingState(),
            getElectionBallotCount(),
            getPublishedElectionResults()
        ]);
        if (!votingState.votingOpen) {
            return;
        }
        if (ballotCount > 0 && published.ballot_count !== ballotCount) {
            await publishLatestElectionTally(user);
        }
    } catch (error) {
        const status = document.getElementById("electionKeyStatus");
        if (status) {
            status.textContent = `Automatic live tally check failed: ${error.message}`;
        }
        console.error(`Automatic live tally check failed: ${error.message}`);
    }
}

function startElectionTallyMonitor(user) {
    if (!electionTallyMonitor) {
        checkElectionTally(user);
        electionTallyMonitor = setInterval(() => checkElectionTally(user), 5000);
    }
}

async function publishLatestElectionTally(user) {
    if (!hasUnlockedElectionPrivateKey()) {
        return;
    }
    if (electionTallyRunning) {
        electionTallyQueued = true;
        return;
    }

    electionTallyRunning = true;
    let retryQueuedUpdate = false;
    try {
        if (!(await getElectionVotingState()).votingOpen) {
            return;
        }
        do {
            electionTallyQueued = false;
            const ballotCount = await getElectionBallotCount();
            if (ballotCount > 0 && hasUnlockedElectionPrivateKey()) {
                const result = await decryptAndPublishElectionResults(user);
                if (!result.ok) {
                    throw new Error(result.message);
                }
                const status = document.getElementById("electionKeyStatus");
                if (status) {
                    status.textContent = `Live tally updated for ${result.ballotCount} encrypted ballot(s).`;
                }
            }
        } while (electionTallyQueued && hasUnlockedElectionPrivateKey());
    } catch (error) {
        retryQueuedUpdate = electionTallyQueued;
        electionTallyQueued = false;
        const status = document.getElementById("electionKeyStatus");
        if (status) {
            status.textContent = `Automatic live tally failed: ${error.message}`;
        }
        console.error(`Automatic live tally failed: ${error.message}`);
    } finally {
        electionTallyRunning = false;
        if (retryQueuedUpdate && hasUnlockedElectionPrivateKey()) {
            setTimeout(() => publishLatestElectionTally(user), 0);
        }
    }
}

function buildFinalResultsAnnouncement(ballotCount, results) {
    const details = results
        .filter((group) => group.candidates.length > 0)
        .map(
            (group) =>
                `${group.position}: ${group.candidates
                    .map((candidate) => `${candidate.name} - ${candidate.votes}`)
                    .join(", ")}`
        );
    const detailedBody = [
        `Voting is closed. Official final tally: ${ballotCount} ballot(s).`,
        ...details
    ].join("\n");
    if (detailedBody.length <= 2000) {
        return detailedBody;
    }

    const winners = results
        .filter((group) => group.candidates.length > 0)
        .map((group) => {
            const highestVoteCount = group.candidates[0].votes;
            if (highestVoteCount === 0) {
                return `${group.position}: No votes were recorded.`;
            }
            const tiedCandidates = group.candidates.filter(
                (candidate) => candidate.votes === highestVoteCount
            );
            return `${group.position}: ${tiedCandidates
                .map((candidate) => `${candidate.name} (${candidate.votes})`)
                .join(", ")}`;
        });
    const summaryBody = [
        `Voting is closed. Official final tally: ${ballotCount} ballot(s).`,
        ...winners,
        "Full candidate totals are available in the Results tab."
    ].join("\n");
    if (summaryBody.length > 2000) {
        throw new Error("Final results are too long to fit in one announcement.");
    }
    return summaryBody;
}

function formatTime(iso) {
    return new Date(iso).toLocaleString();
}

export async function showAdmin(app, user, activeTab = "overview") {
    const isAdmin = user.role === "admin";
    const users = await getProfiles();
    const studentsCount = users.filter((u) => u.role === "student" && u.status === "approved").length;
    await migrateLegacyElectionCandidates(user);
    const [ballotCount, candidates, votes, submittedVoters, votingState] = await Promise.all([
        getElectionBallotCount(),
        getCandidates(),
        isAdmin ? getVotes() : Promise.resolve([]),
        getSubmittedVoterIds(),
        getElectionVotingState()
    ]);
    await migrateLegacyIntrusionAlerts(user);
    const alerts = await getIntrusionAlerts();
    const activeAlerts = alerts.filter((a) => !a.dismissed);

    if (!isAdmin && activeTab === "security_data") {
        activeTab = "overview";
    }

    const alertBannerHtml =
        activeAlerts.length > 0
            ? `
            <div class="intrusion-banner">
                <div class="intrusion-banner-header">
                    <strong>
                        <i class="fa-solid fa-triangle-exclamation"></i>
                        Intrusion Alert (${activeAlerts.length} active)
                    </strong>
                    <span>Latest: ${escapeHtml(activeAlerts[0].message)}</span>
                </div>
                ${
                    isAdmin
                        ? `<button class="btn-outline-light dismiss-alert-btn" data-id="${escapeHtml(activeAlerts[0].id)}">Dismiss</button>`
                        : `<span class="staff-tag">Admin review required</span>`
                }
            </div>
        `
            : "";

    app.innerHTML = `
        <div class="portal-wrapper">
            <header class="portal-nav">
                <div class="portal-brand">
                    <img src="assets/images/ustplogo.png" alt="USTP Logo">
                    <div>
                        <strong>ELEKSYON 2026</strong>
                        <span>${isAdmin ? "Admin Control Panel" : "Election Staff Panel"}</span>
                    </div>
                </div>

                <div class="portal-user">
                    <span class="role-badge ${isAdmin ? "role-admin" : "role-staff"}">
                        ${isAdmin ? "Administrator" : "Election Staff"}
                    </span>
                    <span>
                        <i class="fa-solid ${isAdmin ? "fa-shield-halved" : "fa-user-check"}"></i>
                        ${escapeHtml(user.fullName)}
                    </span>
                    <button id="adminLogoutBtn" class="btn-outline">
                        <i class="fa-solid fa-right-from-bracket"></i> Logout
                    </button>
                </div>
            </header>

            <nav class="portal-tabs">
                <button class="tab-btn ${activeTab === "overview" ? "active" : ""}" data-tab="overview">
                    <i class="fa-solid fa-gauge-high"></i> ${isAdmin ? "Overview & Candidates" : "Turnout & Results"}
                </button>
                <button class="tab-btn ${activeTab === "announcements" ? "active" : ""}" data-tab="announcements">
                    <i class="fa-solid fa-bullhorn"></i> Announcements
                </button>
                <button class="tab-btn ${activeTab === "audit" ? "active" : ""}" data-tab="audit">
                    <i class="fa-solid fa-clipboard-list"></i> Security & Audit Log
                    ${activeAlerts.length > 0 ? `<span class="tab-pill">${activeAlerts.length}</span>` : ""}
                </button>
                ${
                    isAdmin
                        ? `<button class="tab-btn ${activeTab === "security_data" ? "active" : ""}" data-tab="security_data">
                               <i class="fa-solid fa-database"></i> Encryption & Backup
                           </button>`
                        : ""
                }
            </nav>

            <main class="portal-main">
                ${alertBannerHtml}

                <div class="stats-grid">
                    <div class="stat-card">
                        <span>Registered Students</span>
                        <strong>${studentsCount}</strong>
                    </div>
                    <div class="stat-card">
                        <span>Ballots Cast</span>
                        <strong>${ballotCount}</strong>
                    </div>
                    <div class="stat-card">
                        <span>Active Candidates</span>
                        <strong>${candidates.length}</strong>
                    </div>
                    <div class="stat-card ${activeAlerts.length > 0 ? "stat-card-danger" : ""}">
                        <span>Active Security Alerts</span>
                        <strong>${activeAlerts.length}</strong>
                    </div>
                </div>

                <div id="adminTabContent"></div>
            </main>
        </div>
    `;

    const tabContent = document.getElementById("adminTabContent");

    if (!publishedResultsChannel) {
        publishedResultsChannel = subscribeToPublishedElectionResults(
            () => refreshVisibleResults(app),
            (error) => console.error(error.message),
            () => refreshVisibleResults(app)
        );
    }
    if (!resultsRefreshMonitor) {
        resultsRefreshMonitor = setInterval(() => refreshVisibleResults(app), 10000);
    }

    if (activeTab === "overview") {
        await renderOverviewTab(
            tabContent,
            app,
            user,
            isAdmin,
            candidates,
            votingState
        );
    } else if (activeTab === "announcements") {
        await renderAnnouncements(tabContent, user);
    } else if (activeTab === "audit") {
        renderAuditTab(tabContent, app, user, isAdmin, users, alerts, new Set(submittedVoters));
    } else if (activeTab === "security_data" && isAdmin) {
        await renderSecurityDataTab(
            tabContent,
            app,
            user,
            users,
            votes,
            candidates,
            votingState
        );
    }

    document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                await showAdmin(app, user, btn.dataset.tab);
            } catch (error) {
                app.textContent = `Unable to load election data: ${error.message}`;
            }
        });
    });

    if (intrusionAlertsChannel) {
        await removeIntrusionAlertsSubscription(intrusionAlertsChannel);
    }
    intrusionAlertsChannel = subscribeToIntrusionAlerts(
        () => {
            showAdmin(app, user, activeTab).catch((error) => {
                app.textContent = `Unable to refresh intrusion alerts: ${error.message}`;
            });
        },
        (error) => console.error(error.message)
    );

    if (announcementsChannel) {
        await removeAnnouncementsSubscription(announcementsChannel);
        announcementsChannel = null;
    }
    if (activeTab === "announcements") {
        announcementsChannel = subscribeToAnnouncements(
            () => {
                renderAnnouncements(tabContent, user).catch((error) => {
                    tabContent.textContent = `Unable to refresh announcements: ${error.message}`;
                });
            },
            (error) => console.error(error.message)
        );
    }

    if (isAdmin && hasUnlockedElectionPrivateKey() && !electionTallyChannel) {
        electionTallyChannel = subscribeToElectionTallyChanges(
            () => publishLatestElectionTally(user),
            (error) => {
                const status = document.getElementById("electionKeyStatus");
                if (status) {
                    status.textContent = `Automatic live tally connection failed: ${error.message}`;
                }
                console.error(error.message);
            },
            () => checkElectionTally(user)
        );
        startElectionTallyMonitor(user);
    }

    document.querySelectorAll(".dismiss-alert-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                await dismissIntrusionAlert(btn.dataset.id, user);
                await showAdmin(app, user, activeTab);
            } catch (error) {
                alert(error.message);
            }
        });
    });

    document.getElementById("adminLogoutBtn").addEventListener("click", async () => {
        const { error } = await getSupabaseClient().auth.signOut();
        if (error) {
            alert(`Could not sign out from Supabase: ${error.message}`);
            return;
        }
        stopSessionTimeout(true);
        if (intrusionAlertsChannel) {
            await removeIntrusionAlertsSubscription(intrusionAlertsChannel);
            intrusionAlertsChannel = null;
        }
        if (announcementsChannel) {
            await removeAnnouncementsSubscription(announcementsChannel);
            announcementsChannel = null;
        }
        if (electionTallyChannel) {
            await removeElectionRealtimeSubscription(electionTallyChannel);
            electionTallyChannel = null;
        }
        if (publishedResultsChannel) {
            await removeElectionRealtimeSubscription(publishedResultsChannel);
            publishedResultsChannel = null;
        }
        if (electionTallyMonitor) {
            clearInterval(electionTallyMonitor);
            electionTallyMonitor = null;
        }
        if (resultsRefreshMonitor) {
            clearInterval(resultsRefreshMonitor);
            resultsRefreshMonitor = null;
        }
        electionTallyRunning = false;
        electionTallyQueued = false;
        clearElectionPrivateKey();
        sessionStorage.removeItem(SESSION_KEY);
        window.dispatchEvent(new Event("eleksyon:navigate"));
    });
}

async function renderOverviewTab(container, app, user, isAdmin, candidates, votingState) {
    const votingOpen = votingState.votingOpen;
    const electionCanBeEdited = !votingOpen && votingState.closedAt === null;
    if (!isAdmin) {
        const status = votingOpen
            ? "open"
            : votingState.closedAt
                ? "closed"
                : "being prepared";
        container.innerHTML = `
            <div class="rbac-notice">
                <i class="fa-solid fa-lock"></i>
                <strong>Role-Based Access Control (Staff Role):</strong>
                You can monitor live turnout, unlock student accounts, review security logs, and publish announcements to all signed-in users.
                Candidate management, vote resets, and database backup/restore are restricted to Election Administrators.
                Voting for ${escapeHtml(votingState.electionName)} is currently ${status}.
            </div>
            <div id="staffResultsContainer"></div>
        `;
        await renderResults(document.getElementById("staffResultsContainer"));
        return;
    }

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
                    ${
                        electionCanBeEdited
                            ? `<button class="btn-danger delete-btn" data-id="${escapeHtml(c.id)}">
                                   <i class="fa-solid fa-trash"></i> Remove
                               </button>`
                            : '<span class="status-badge status-muted">Locked</span>'
                    }
                </td>
            </tr>
        `
        )
        .join("");

    container.innerHTML = `
        <div class="portal-card">
            <h2>Manage Candidates</h2>
            ${
                electionCanBeEdited
                    ? `<p class="portal-subtitle">All form inputs are validated and screened for SQL injection or script payloads.</p>
                       <form id="addCandidateForm" class="admin-form">
                           <input type="text" id="candName" placeholder="Candidate Full Name" required>
                           <select id="candPosition">${positionOptions}</select>
                           <input type="text" id="candParty" placeholder="Partylist (e.g. Unity Party)" required>
                           <input type="text" id="candPlatform" placeholder="Short Platform / Advocacy" required>
                           <button type="submit" class="btn-primary">
                               <i class="fa-solid fa-plus"></i> Add Candidate
                           </button>
                       </form>
                       <p id="candFormError" class="inline-error"></p>`
                    : '<p class="portal-subtitle">Candidate changes are locked after voting starts or closes.</p>'
            }
        </div>

        <div class="portal-card">
            <div class="results-header">
                <h2>Candidate List</h2>
                ${electionCanBeEdited ? `<button id="resetVotesBtn" class="btn-danger">
                    <i class="fa-solid fa-rotate-left"></i> Reset All Votes
                </button>` : ""}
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
    `;

    await renderResults(document.getElementById("adminResultsContainer"));

    if (electionCanBeEdited) {
        document.getElementById("addCandidateForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        let result;
        try {
            result = await addCandidate(
                {
                    name: document.getElementById("candName").value,
                    position: document.getElementById("candPosition").value,
                    party: document.getElementById("candParty").value,
                    platform: document.getElementById("candPlatform").value
                },
                user
            );
        } catch (error) {
            document.getElementById("candFormError").textContent = error.message;
            return;
        }

        if (!result.ok) {
            document.getElementById("candFormError").textContent = result.message;
            return;
        }
        try {
            await showAdmin(app, user, "overview");
        } catch (error) {
            document.getElementById("candFormError").textContent = error.message;
        }
        });
    }

    document.querySelectorAll(".delete-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            if (confirm("Remove this candidate from the election?")) {
                try {
                    const result = await deleteCandidate(btn.dataset.id, user);
                    if (!result.ok) {
                        alert(result.message);
                        return;
                    }
                    await showAdmin(app, user, "overview");
                } catch (error) {
                    alert(error.message);
                }
            }
        });
    });

    if (electionCanBeEdited) {
        document.getElementById("resetVotesBtn").addEventListener("click", async () => {
        if (confirm("Clear all submitted votes? This cannot be undone.")) {
            try {
                const result = await resetVotes(user);
                if (!result.ok) {
                    alert(result.message);
                    return;
                }
                await showAdmin(app, user, "overview");
            } catch (error) {
                alert(error.message);
            }
        }
        });
    }
}

function renderAuditTab(container, app, user, isAdmin, users, alerts, submittedVoters) {
    const lockouts = getLockouts();
    const logs = getAuditLogs();

    const userRows = users
        .map((u) => {
            const lock = lockouts[u.studentId.toLowerCase()];
            const isLocked = lock?.lockedUntil && Date.now() < lock.lockedUntil;
            const voted = u.role === "student" ? (submittedVoters.has(u.id) ? "Voted" : "Not Voted") : "N/A";
            return `
                <tr>
                    <td><strong>${escapeHtml(u.studentId)}</strong></td>
                    <td>${escapeHtml(u.fullName)}</td>
                    <td><span class="role-badge role-${escapeHtml(u.role)}">${escapeHtml(u.role)}</span></td>
                    <td>
                        ${
                            u.status === "approved"
                                ? '<span class="status-badge status-ok">Approved</span>'
                                : isAdmin && u.role === "student"
                                ? `<button class="btn-small approve-user-btn" data-id="${escapeHtml(u.id)}">Approve</button>`
                                : '<span class="status-badge status-danger">Pending</span>'
                        }
                    </td>
                    <td>${voted}</td>
                    <td>
                        ${
                            isLocked
                                ? `<span class="status-badge status-danger">Locked</span>
                                   <button class="btn-small unlock-btn" data-id="${escapeHtml(u.studentId)}">Unlock</button>`
                                : `<span class="status-badge status-ok">Active</span>`
                        }
                    </td>
                </tr>
            `;
        })
        .join("");

    const alertRows = alerts
        .map(
            (a) => `
            <tr>
                <td>${escapeHtml(formatTime(a.timestamp))}</td>
                <td><span class="status-badge status-danger">${escapeHtml(a.type)}</span></td>
                <td>${escapeHtml(a.target)}</td>
                <td>${escapeHtml(a.message)}</td>
                <td>
                    ${
                        a.dismissed
                            ? '<span class="status-badge status-muted">Dismissed</span>'
                            : isAdmin
                            ? `<button class="btn-small dismiss-row-btn" data-id="${escapeHtml(a.id)}">Dismiss</button>`
                            : '<span class="status-badge status-danger">Active</span>'
                    }
                </td>
            </tr>
        `
        )
        .join("");

    const logRows = logs
        .map(
            (l) => `
            <tr>
                <td>${escapeHtml(formatTime(l.timestamp))}</td>
                <td><strong>${escapeHtml(l.actor)}</strong></td>
                <td><code>${escapeHtml(l.action)}</code></td>
                <td>${escapeHtml(l.details)}</td>
                <td><span class="status-badge status-${l.status === "OK" ? "ok" : "danger"}">${escapeHtml(l.status)}</span></td>
            </tr>
        `
        )
        .join("");

    container.innerHTML = `
        <div class="portal-card">
            <h2>Registered Accounts & Lockout Control</h2>
            <p class="portal-subtitle">New student accounts need administrator approval before sign-in. Accounts lock after 5 failed attempts; Admin and Election Staff can unlock voters.</p>
            <div class="table-wrap">
                <table class="admin-table">
                    <thead>
                        <tr>
                            <th>Student ID / Username</th>
                            <th>Full Name</th>
                            <th>Role</th>
                            <th>Approval</th>
                            <th>Voting Status</th>
                            <th>Account Status</th>
                        </tr>
                    </thead>
                    <tbody>${userRows || '<tr><td colspan="6">No accounts found.</td></tr>'}</tbody>
                </table>
            </div>
        </div>

        <div class="portal-card">
            <h2>Intrusion Alerts</h2>
            <p class="portal-subtitle">Automatic alerts for brute-force lockouts, blocked SQL injection attempts, and privilege escalation.</p>
            <div class="table-wrap">
                <table class="admin-table">
                    <thead>
                        <tr>
                            <th>Timestamp</th>
                            <th>Alert Type</th>
                            <th>Target</th>
                            <th>Details</th>
                            <th>Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${alertRows || '<tr><td colspan="5">No intrusion alerts recorded.</td></tr>'}
                    </tbody>
                </table>
            </div>
        </div>

        <div class="portal-card">
            <h2>System Audit Log</h2>
            <p class="portal-subtitle">Chronological trail of logins, registrations, ballots, candidate changes, and security events.</p>
            <div class="table-wrap">
                <table class="admin-table">
                    <thead>
                        <tr>
                            <th>Timestamp</th>
                            <th>Actor</th>
                            <th>Action</th>
                            <th>Details</th>
                            <th>Result</th>
                        </tr>
                    </thead>
                    <tbody>${logRows}</tbody>
                </table>
            </div>
        </div>
    `;

    document.querySelectorAll(".unlock-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            unlockUserAccount(btn.dataset.id, user);
            try {
                await showAdmin(app, user, "audit");
            } catch (error) {
                alert(error.message);
            }
        });
    });

    document.querySelectorAll(".approve-user-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
                const studentId = await approveProfile(btn.dataset.id);
                addAuditLog(user.studentId, "ACCOUNT_APPROVED", `Approved student account "${studentId}".`);
                await showAdmin(app, user, "audit");
            } catch (error) {
                btn.disabled = false;
                alert(error.message);
            }
        });
    });

    document.querySelectorAll(".dismiss-row-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                await dismissIntrusionAlert(btn.dataset.id, user);
                await showAdmin(app, user, "audit");
            } catch (error) {
                alert(error.message);
            }
        });
    });
}

async function renderSecurityDataTab(container, app, user, users, votes, candidates, votingState) {
    const archives = await getElectionArchives();
    const keyConfig = await getElectionPublicKey();
    const candidatesReady = POSITIONS.every((position) =>
        candidates.some((candidate) => candidate.position === position)
    );
    const encryptedVoteRows = votes
        .map(
            (v) => `
            <tr>
                <td><strong>${escapeHtml(v.id)}</strong></td>
                <td>${escapeHtml(v.algorithm)}</td>
                <td class="mono-cell">${escapeHtml(v.iv)}</td>
                <td class="mono-cell">${escapeHtml(v.wrappedKey)}</td>
                <td class="mono-cell">${escapeHtml(v.ciphertext)}</td>
            </tr>
        `
        )
        .join("");
    const keyManagementHtml = keyConfig
        ? `
            <p class="portal-subtitle">Election public key is installed. The private key is never saved in Supabase.</p>
            <form id="unlockElectionKeyForm" class="admin-form">
                <input type="file" id="electionPrivateKeyFile" accept=".json,application/json" required>
                <input type="password" id="electionPrivateKeyPassphrase" placeholder="Private-key file passphrase" required>
                <button type="submit" class="btn-outline">Unlock Private Key for This Session</button>
            </form>
            <p id="electionKeyStatus" class="backup-status"></p>
            ${
                votingState.votingOpen
                    ? `<button id="publishResultsBtn" class="btn-primary" ${hasUnlockedElectionPrivateKey() ? "" : "disabled"}>
                           <i class="fa-solid fa-calculator"></i> Decrypt & Publish Live Tally
                       </button>
                       <p class="portal-subtitle">With the key unlocked, this Admin session automatically updates the live tally while voting is open.</p>`
                    : '<p class="portal-subtitle">Voting is closed. The tally is no longer updated automatically.</p>'
            }
            <div id="adminPublishedResults"></div>
        `
        : `
            <p class="portal-subtitle">Generate the election key once before voting starts. Save the downloaded private-key file and its passphrase securely; losing them makes stored ballots impossible to decrypt.</p>
            <form id="generateElectionKeyForm" class="admin-form">
                <input type="password" id="newElectionKeyPassphrase" placeholder="Private-key file passphrase (12+ characters)" minlength="12" required>
                <input type="password" id="confirmElectionKeyPassphrase" placeholder="Confirm passphrase" minlength="12" required>
                <button type="submit" class="btn-primary">Generate Election Key & Download Private Key</button>
            </form>
            <p id="electionKeyStatus" class="backup-status"></p>
        `;

    const profileRows = users
        .map(
            (profile) => `
            <tr>
                <td><strong>${escapeHtml(profile.studentId)}</strong></td>
                <td>${escapeHtml(profile.fullName)}</td>
                <td><span class="role-badge role-${escapeHtml(profile.role)}">${escapeHtml(profile.role)}</span></td>
                <td>${escapeHtml(formatTime(profile.createdAt))}</td>
            </tr>
        `
        )
        .join("");

    const archiveRows = archives
        .map((archive) => {
            const counts = archive.results?.counts || {};
            const candidateResults = archive.results
                ? (archive.candidates || [])
                .map((candidate) => {
                    const votes = counts[candidate.position]?.[candidate.id] || 0;
                    return `<li>${escapeHtml(candidate.position)} - ${escapeHtml(candidate.name)}: ${escapeHtml(String(votes))}</li>`;
                })
                .join("")
                : "";
            const archivedAnnouncement = archive.finalAnnouncement?.body
                ? `<p>${escapeHtml(archive.finalAnnouncement.body)}</p>`
                : "";
            return `
                <details class="archive-election-item">
                    <summary>
                        ${escapeHtml(archive.electionName)} -
                        ${archive.ballotCount} ballot(s), closed ${escapeHtml(formatTime(archive.closedAt))}
                    </summary>
                    <p class="portal-subtitle">Archived ${escapeHtml(formatTime(archive.archivedAt))}.</p>
                    ${
                        archive.results
                            ? candidateResults
                                ? `<h3>Archived tally</h3><ul>${candidateResults}</ul>`
                                : "<p>A published tally was saved, but there are no archived candidate totals.</p>"
                            : "<p>No published tally was saved for this election.</p>"
                    }
                    ${archivedAnnouncement ? `<h3>Final announcement</h3>${archivedAnnouncement}` : ""}
                </details>
            `;
        })
        .join("");

    container.innerHTML = `
        <div class="portal-card">
            <h2>Voting Control</h2>
            ${
                votingState.votingOpen
                    ? `<p class="portal-subtitle">Voting is open. Closing it permanently stops new ballots and locks candidate changes and vote resets.</p>
                       <button id="closeVotingBtn" class="btn-danger">
                           <i class="fa-solid fa-lock"></i> Close Voting
                       </button>`
                    : votingState.closedAt
                        ? `<p class="portal-subtitle">${escapeHtml(votingState.electionName)} was closed on ${escapeHtml(formatTime(votingState.closedAt))}. The election is read-only.</p>
                           <p class="portal-subtitle">${
                               votingState.finalAnnouncementPublished
                                   ? "The official final results announcement has been published."
                                   : "Unlock this election's private key, then publish its final tally before preparing the next election."
                           }</p>
                           ${
                               votingState.finalAnnouncementPublished
                                   ? `<form id="newElectionForm" class="admin-form">
                                          <h3>Prepare Another Election</h3>
                                          <p class="portal-subtitle">The previous ballots and results will be archived. Generate a fresh encryption key; keep its private-key file and passphrase safe.</p>
                                          <input type="text" id="newElectionName" minlength="3" maxlength="120" placeholder="New election name" required>
                                          <input type="password" id="newElectionPassphrase" minlength="12" placeholder="New key passphrase (12+ characters)" required>
                                          <input type="password" id="confirmNewElectionPassphrase" minlength="12" placeholder="Confirm new key passphrase" required>
                                          <button type="submit" class="btn-primary">
                                              <i class="fa-solid fa-key"></i> Generate New Key & Prepare Election
                                          </button>
                                      </form>`
                                   : `<button id="publishFinalResultsBtn" class="btn-primary" ${hasUnlockedElectionPrivateKey() ? "" : "disabled"}>
                                          <i class="fa-solid fa-bullhorn"></i> Publish Final Results & Announcement
                                      </button>`
                           }`
                        : `<p class="portal-subtitle">${escapeHtml(votingState.electionName)} is being prepared. Voting remains closed until the Admin starts it.</p>
                           <p class="portal-subtitle">${
                               candidatesReady
                                   ? "A new encryption key and candidates for every position are ready."
                                   : "Add at least one active candidate for each position before starting voting."
                           }</p>
                           <button id="startVotingBtn" class="btn-primary" ${candidatesReady && keyConfig ? "" : "disabled"}>
                               <i class="fa-solid fa-play"></i> Enable Voting
                           </button>`
            }
            <p id="electionControlStatus" class="backup-status" aria-live="polite"></p>
        </div>

        <div class="portal-card">
            <h2>Archived Elections</h2>
            <p class="portal-subtitle">Past ballots, tallies, and final announcements are retained as read-only history. Archives include encrypted ballots; keep each election's private-key file separately.</p>
            <div class="archived-election-list">
                ${archiveRows || '<p class="portal-subtitle">No previous elections have been archived yet.</p>'}
            </div>
        </div>

        <div class="portal-card">
            <h2>Private Ballot Encryption Key</h2>
            ${keyManagementHtml}
        </div>

        <div class="portal-card">
            <h2>Complete Application Backup & Restore</h2>
            <p class="portal-subtitle">Backs up profiles, candidates, encrypted ballots, voter status, results, announcements, security alerts, and this browser's audit log and lockouts. Supabase Auth accounts and passwords are not included; accounts must already exist in Supabase to restore their profile data. The private decryption key is never included.</p>
            <p class="portal-subtitle">Backup files contain student profile information. Store them securely and share only with authorized Administrators.</p>
            <div class="backup-controls">
                <button id="downloadBackupBtn" class="btn-primary">
                    <i class="fa-solid fa-download"></i> Download Backup (.json)
                </button>

                <div class="restore-group">
                    <input type="file" id="restoreFileInput" accept=".json">
                    <button id="restoreBackupBtn" class="btn-outline">
                        <i class="fa-solid fa-upload"></i> Restore Backup
                    </button>
                </div>
            </div>
            <p id="backupStatus" class="backup-status"></p>
        </div>

        <div class="portal-card">
            <h2>Auth Password Storage</h2>
            <p class="portal-subtitle">Supabase Auth stores salted bcrypt password hashes in its protected auth.users table. Hashes are deliberately not exposed to this browser or the app.</p>
            <div class="table-wrap">
                <table class="admin-table">
                    <thead>
                        <tr>
                            <th>Student ID / Username</th>
                            <th>Full Name</th>
                            <th>Role</th>
                            <th>Created</th>
                        </tr>
                    </thead>
                    <tbody>${profileRows || '<tr><td colspan="4">No profiles found.</td></tr>'}</tbody>
                </table>
            </div>
            <p class="portal-subtitle">For database proof, use the Supabase SQL Editor query documented in README.md. Do not copy or publish hash values.</p>
        </div>

        <div class="portal-card">
            <h2>AES-256-GCM Encrypted Ballots</h2>
            <p class="portal-subtitle">Each ballot uses a unique AES key and 96-bit IV. The AES key is wrapped with the election RSA public key; voter identity is stored separately so the encrypted ballot rows contain no voter ID.</p>
            <h3 class="position-title">Encrypted Ballots</h3>
            <div class="table-wrap">
                <table class="admin-table">
                    <thead>
                        <tr>
                            <th>Ballot ID</th>
                            <th>Algorithm</th>
                            <th>IV (Base64)</th>
                            <th>Wrapped AES Key</th>
                            <th>Ciphertext (Base64)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${encryptedVoteRows || '<tr><td colspan="5">No ballots cast yet. Submit a student vote to see encrypted ballot ciphertext.</td></tr>'}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    const backupStatus = document.getElementById("backupStatus");
    const electionKeyStatus = document.getElementById("electionKeyStatus");
    const electionControlStatus = document.getElementById("electionControlStatus");

    if (votingState.votingOpen) {
        document.getElementById("closeVotingBtn").addEventListener("click", async () => {
            if (!confirm("Close voting permanently? No new ballots can be submitted after this.")) {
                return;
            }
            const button = document.getElementById("closeVotingBtn");
            button.disabled = true;
            try {
                await closeElectionVoting();
                await showAdmin(app, user, "security_data");
            } catch (error) {
                electionControlStatus.textContent = error.message;
                button.disabled = false;
            }
        });
    } else if (
        votingState.closedAt &&
        !votingState.finalAnnouncementPublished &&
        hasUnlockedElectionPrivateKey()
    ) {
        document.getElementById("publishFinalResultsBtn").addEventListener("click", async () => {
            const button = document.getElementById("publishFinalResultsBtn");
            button.disabled = true;
            electionControlStatus.textContent = "";
            try {
                const tally = await decryptAndPublishElectionResults(user);
                if (!tally.ok) {
                    throw new Error(tally.message);
                }
                const results = await getResultsByPosition();
                const body = buildFinalResultsAnnouncement(tally.ballotCount, results);
                const announced = await publishFinalElectionAnnouncement(body);
                electionControlStatus.textContent = announced
                    ? "Final tally published and announced to all signed-in users."
                    : "An official final results announcement already exists.";
                await showAdmin(app, user, "security_data");
            } catch (error) {
                electionControlStatus.textContent = error.message;
                button.disabled = false;
            }
        });
    } else if (votingState.closedAt && votingState.finalAnnouncementPublished) {
        document.getElementById("newElectionForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const electionName = document.getElementById("newElectionName").value.trim();
            const passphrase = document.getElementById("newElectionPassphrase").value;
            const confirmation = document.getElementById("confirmNewElectionPassphrase").value;
            if (passphrase !== confirmation) {
                electionControlStatus.textContent = "The new key passphrases do not match.";
                return;
            }

            const button = form.querySelector("button[type='submit']");
            button.disabled = true;
            electionControlStatus.textContent = "";
            let generatedKey = false;
            try {
                const keyPair = await generateElectionKeyPair(passphrase);
                generatedKey = true;
                const blob = new Blob([keyPair.privateKeyFile], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                const fileTag = electionName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
                link.href = url;
                link.download = `eleksyon-${fileTag || "next-election"}-private-key.json`;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                if (!confirm("A new password-protected private-key file was downloaded. Save it safely before continuing. This starts a new election with a fresh public key and archives the previous election. Continue?")) {
                    clearElectionPrivateKey();
                    electionControlStatus.textContent = "New election cancelled. The previous election remains archived and closed.";
                    button.disabled = false;
                    return;
                }

                await startNextElection(electionName, keyPair.publicKey);
                electionControlStatus.textContent = "Previous election archived. The new election is prepared; add candidates, then enable voting.";
                await showAdmin(app, user, "security_data");
            } catch (error) {
                if (generatedKey) {
                    clearElectionPrivateKey();
                }
                electionControlStatus.textContent = `Could not prepare the new election: ${error.message}`;
                button.disabled = false;
            }
        });
    } else if (!votingState.votingOpen && !votingState.closedAt) {
        document.getElementById("startVotingBtn").addEventListener("click", async () => {
            const button = document.getElementById("startVotingBtn");
            button.disabled = true;
            try {
                await startElectionVoting();
                await showAdmin(app, user, "security_data");
            } catch (error) {
                electionControlStatus.textContent = error.message;
                button.disabled = false;
            }
        });
    }

    if (!keyConfig) {
        document.getElementById("generateElectionKeyForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            const passphrase = document.getElementById("newElectionKeyPassphrase").value;
            if (passphrase !== document.getElementById("confirmElectionKeyPassphrase").value) {
                electionKeyStatus.textContent = "The passphrases do not match.";
                return;
            }

            try {
                const keyPair = await generateElectionKeyPair(passphrase);
                const blob = new Blob([keyPair.privateKeyFile], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = "eleksyon-election-private-key.json";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                if (!confirm("A password-protected private-key file was downloaded. Save it safely before continuing. Install the matching public key for this election?")) {
                    electionKeyStatus.textContent = "Key setup cancelled. No election public key was saved.";
                    return;
                }
                await installElectionPublicKey(keyPair.publicKey);
                await showAdmin(app, user, "security_data");
            } catch (error) {
                electionKeyStatus.textContent = error.message;
            }
        });
    } else {
        document.getElementById("unlockElectionKeyForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            const file = document.getElementById("electionPrivateKeyFile").files[0];
            if (!file) {
                electionKeyStatus.textContent = "Choose the protected election private-key file.";
                return;
            }
            try {
                await unlockElectionPrivateKeyFromFile(
                    await file.text(),
                    document.getElementById("electionPrivateKeyPassphrase").value
                );
                electionKeyStatus.textContent = "Private key unlocked in memory for this session.";
                await showAdmin(app, user, "security_data");
            } catch (error) {
                electionKeyStatus.textContent = error.message;
            }
        });

        if (votingState.votingOpen) {
            document.getElementById("publishResultsBtn").addEventListener("click", async () => {
                const button = document.getElementById("publishResultsBtn");
                button.disabled = true;
                try {
                    const result = await decryptAndPublishElectionResults(user);
                    if (!result.ok) {
                        electionKeyStatus.textContent = result.message;
                        return;
                    }
                    electionKeyStatus.textContent = `Published results for ${result.ballotCount} encrypted ballot(s).`;
                    await renderResults(document.getElementById("adminPublishedResults"));
                } catch (error) {
                    electionKeyStatus.textContent = error.message;
                } finally {
                    button.disabled = !hasUnlockedElectionPrivateKey();
                }
            });
        }
        await renderResults(document.getElementById("adminPublishedResults"));
    }

    document.getElementById("downloadBackupBtn").addEventListener("click", async () => {
        let result;
        try {
            result = await exportBackupData(user);
        } catch (error) {
            backupStatus.textContent = error.message;
            return;
        }
        if (!result.ok) {
            backupStatus.textContent = result.message;
            return;
        }
        const blob = new Blob([result.json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const dateTag = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `eleksyon-backup-${dateTag}.json`;
        a.click();
        URL.revokeObjectURL(url);
        backupStatus.textContent = `Complete application backup downloaded (eleksyon-backup-${dateTag}.json).`;
    });

    document.getElementById("restoreBackupBtn").addEventListener("click", async () => {
        const file = document.getElementById("restoreFileInput").files[0];
        if (!file) {
            backupStatus.textContent = "Please choose a .json backup file first.";
            return;
        }
        if (!confirm("Restore this application backup? It replaces the profiles and election data, announcements, and security alerts in Supabase. It cannot recreate Auth accounts. The current browser's audit log and lockouts will also be replaced. This cannot be undone.")) {
            return;
        }
        const text = await file.text();
        let result;
        try {
            result = await restoreBackupData(text, user);
        } catch (error) {
            backupStatus.textContent = error.message;
            return;
        }
        if (!result.ok) {
            backupStatus.textContent = result.message;
            return;
        }
        alert(`Backup restored successfully (exported ${formatTime(result.exportedAt)}).`);
        await showAdmin(app, user, "security_data");
    });
}