import { renderVoting } from "./voting.js";
import { renderCandidates, escapeHtml, SESSION_KEY } from "./candidates.js";
import {
    getSupabaseClient,
    removeAnnouncementsSubscription,
    removeElectionRealtimeSubscription,
    subscribeToAnnouncements,
    subscribeToElectionVotingChanges,
    subscribeToPublishedElectionResults
} from "./supabase.js";
import { renderResults } from "./results.js";
import { renderAnnouncements } from "./announcements.js";
import { stopSessionTimeout } from "./session-timeout.js";

export function showDashboard(app, user) {
    app.innerHTML = `
        <div class="portal-wrapper">
            <header class="portal-nav">
                <div class="portal-brand">
                    <img src="assets/images/ustplogo.png" alt="USTP Logo">
                    <div>
                        <strong>ELEKSYON 2026</strong>
                        <span>Student Voter Portal</span>
                    </div>
                </div>

                <div class="portal-user">
                    <span class="role-badge role-student">Student Voter</span>
                    <span>
                        <i class="fa-solid fa-user-graduate"></i>
                        ${escapeHtml(user.fullName)} (${escapeHtml(user.studentId)})
                    </span>
                    <button id="logoutBtn" class="btn-outline">
                        <i class="fa-solid fa-right-from-bracket"></i> Logout
                    </button>
                </div>
            </header>

            <nav class="portal-tabs">
                <button class="tab-btn active" data-tab="vote">
                    <i class="fa-solid fa-check-to-slot"></i> Vote Now
                </button>
                <button class="tab-btn" data-tab="candidates">
                    <i class="fa-solid fa-users"></i> Candidates
                </button>
                <button class="tab-btn" data-tab="results">
                    <i class="fa-solid fa-chart-bar"></i> Live Results
                </button>
                <button class="tab-btn" data-tab="announcements">
                    <i class="fa-solid fa-bullhorn"></i> Announcements
                </button>
            </nav>

            <main id="portalContent" class="portal-main"></main>
        </div>
    `;

    const content = document.getElementById("portalContent");
    const tabs = document.querySelectorAll(".tab-btn");
    let activeTab = "vote";
    let resultsChannel;
    let votingControlChannel;
    let resultsRefreshTimer;
    let announcementsChannel;

    async function switchTab(tabName) {
        activeTab = tabName;
        tabs.forEach((btn) =>
            btn.classList.toggle("active", btn.dataset.tab === tabName)
        );

        try {
            if (tabName === "vote") {
                await renderVoting(content, user, () => switchTab("results"));
                if (!votingControlChannel) {
                    votingControlChannel = subscribeToElectionVotingChanges(
                        () => {
                            if (activeTab === "vote") {
                                renderVoting(content, user, () => switchTab("results")).catch((error) => {
                                    content.textContent = `Unable to refresh voting status: ${error.message}`;
                                });
                            }
                        },
                        (error) => console.error(error.message)
                    );
                }
            } else if (tabName === "candidates") {
                await renderCandidates(content);
            } else if (tabName === "results") {
                if (!resultsRefreshTimer) {
                    resultsRefreshTimer = setInterval(() => {
                        renderResults(content).catch((error) => {
                            content.textContent = `Unable to refresh live results: ${error.message}`;
                        });
                    }, 5000);
                }
                if (!resultsChannel) {
                    resultsChannel = subscribeToPublishedElectionResults(
                        () => {
                            if (activeTab === "results") {
                                renderResults(content).catch((error) => {
                                    content.textContent = `Unable to refresh live results: ${error.message}`;
                                });
                            }
                        },
                        (error) => console.error(error.message),
                        () => {
                            if (activeTab === "results") {
                                renderResults(content).catch((error) => {
                                    content.textContent = `Unable to refresh live results: ${error.message}`;
                                });
                            }
                        }
                    );
                }
                await renderResults(content);
            } else if (tabName === "announcements") {
                await renderAnnouncements(content, user);
                if (!announcementsChannel) {
                    announcementsChannel = subscribeToAnnouncements(
                        () => {
                            if (activeTab === "announcements") {
                                renderAnnouncements(content, user).catch((error) => {
                                    content.textContent = `Unable to refresh announcements: ${error.message}`;
                                });
                            }
                        },
                        (error) => console.error(error.message)
                    );
                }
            }
        } catch (error) {
            content.textContent = `Unable to load election data: ${error.message}`;
        }
        if (tabName !== "results" && resultsChannel) {
            await removeElectionRealtimeSubscription(resultsChannel);
            resultsChannel = null;
        }
        if (tabName !== "results" && resultsRefreshTimer) {
            clearInterval(resultsRefreshTimer);
            resultsRefreshTimer = null;
        }
        if (tabName !== "announcements" && announcementsChannel) {
            await removeAnnouncementsSubscription(announcementsChannel);
            announcementsChannel = null;
        }
        if (tabName !== "vote" && votingControlChannel) {
            await removeElectionRealtimeSubscription(votingControlChannel);
            votingControlChannel = null;
        }
    }

    tabs.forEach((btn) => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("logoutBtn").addEventListener("click", async () => {
        const { error } = await getSupabaseClient().auth.signOut();
        if (error) {
            alert(`Could not sign out from Supabase: ${error.message}`);
            return;
        }
        stopSessionTimeout(true);
        if (resultsChannel) {
            await removeElectionRealtimeSubscription(resultsChannel);
            resultsChannel = null;
        }
        if (resultsRefreshTimer) {
            clearInterval(resultsRefreshTimer);
            resultsRefreshTimer = null;
        }
        if (announcementsChannel) {
            await removeAnnouncementsSubscription(announcementsChannel);
            announcementsChannel = null;
        }
        if (votingControlChannel) {
            await removeElectionRealtimeSubscription(votingControlChannel);
            votingControlChannel = null;
        }
        sessionStorage.removeItem(SESSION_KEY);
        window.dispatchEvent(new Event("eleksyon:navigate"));
    });

    switchTab("vote");
}