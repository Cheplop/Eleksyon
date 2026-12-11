import { initData, SESSION_KEY } from "./candidates.js";
import { showLogin } from "./auth.js";
import { showDashboard } from "./dashboard.js";
import { showAdmin } from "./admin.js";
import { getProfileById, getSupabaseClient, isSupabaseConfigured } from "./supabase.js";
import { clearElectionPrivateKey } from "./ballot-crypto.js";
import {
    hasSessionTimedOut,
    startSessionTimeout,
    stopSessionTimeout
} from "./session-timeout.js";

const app = document.getElementById("app");
const SESSION_TIMEOUT_NOTICE_KEY = "eleksyon_v2_session_timeout_notice";

async function expireSession() {
    stopSessionTimeout(true);
    sessionStorage.removeItem(SESSION_KEY);
    clearElectionPrivateKey();

    let notice = "You were signed out after 15 minutes of inactivity. Please sign in again.";
    try {
        const { error } = await getSupabaseClient().auth.signOut();
        if (error) {
            notice += ` Supabase sign-out also failed: ${error.message}`;
        }
    } catch (error) {
        notice += ` Supabase sign-out also failed: ${error.message}`;
    }

    sessionStorage.setItem(SESSION_TIMEOUT_NOTICE_KEY, notice);
    window.dispatchEvent(new Event("eleksyon:navigate"));
}

async function renderApp() {
    try {
        if (!isSupabaseConfigured()) {
            throw new Error("Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local, then restart Vite.");
        }

        const saved = sessionStorage.getItem(SESSION_KEY);
        let user = null;
        let loginNotice = sessionStorage.getItem(SESSION_TIMEOUT_NOTICE_KEY) || "";
        sessionStorage.removeItem(SESSION_TIMEOUT_NOTICE_KEY);

        if (saved) {
            const { data, error } = await getSupabaseClient().auth.getSession();
            if (error) {
                throw new Error(`Could not verify the Supabase session: ${error.message}`);
            }
            if (data.session) {
                if (hasSessionTimedOut(data.session.user.id)) {
                    stopSessionTimeout(true);
                    const { error: signOutError } = await getSupabaseClient().auth.signOut();
                    if (signOutError) {
                        loginNotice = `You were signed out after 15 minutes of inactivity, but Supabase sign-out failed: ${signOutError.message}`;
                    } else {
                        loginNotice = "You were signed out after 15 minutes of inactivity. Please sign in again.";
                    }
                    sessionStorage.removeItem(SESSION_KEY);
                } else {
                    user = await getProfileById(data.session.user.id);
                    if (user.status !== "approved") {
                        const { error: signOutError } = await getSupabaseClient().auth.signOut();
                        if (signOutError) {
                            throw new Error(`Your account is awaiting approval, but sign-out failed: ${signOutError.message}`);
                        }
                        user = null;
                    }
                    sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
                }
            } else {
                sessionStorage.removeItem(SESSION_KEY);
                stopSessionTimeout();
            }
        }

        if (!user) {
            stopSessionTimeout();
            clearElectionPrivateKey();
            sessionStorage.removeItem(SESSION_KEY);
            showLogin(app, loginNotice);
        } else {
            startSessionTimeout(user.id, expireSession);
            if (user.role === "admin" || user.role === "staff") {
                if (user.role !== "admin") {
                    clearElectionPrivateKey();
                }
                await showAdmin(app, user);
            } else {
                clearElectionPrivateKey();
                showDashboard(app, user);
            }
        }
    } catch (error) {
        app.textContent = `Unable to load the application: ${error.message}`;
    }
}

window.addEventListener("eleksyon:navigate", renderApp);

initData().then(renderApp).catch((error) => {
    app.textContent = `Unable to initialize the application: ${error.message}`;
});