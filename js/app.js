import { initData, SESSION_KEY } from "./candidates.js";
import { showLogin } from "./auth.js";
import { showDashboard } from "./dashboard.js";
import { showAdmin } from "./admin.js";
import { getProfileById, getSupabaseClient, isSupabaseConfigured } from "./supabase.js";
import { clearElectionPrivateKey } from "./ballot-crypto.js";

const app = document.getElementById("app");

async function renderApp() {
    try {
        if (!isSupabaseConfigured()) {
            throw new Error("Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local, then restart Vite.");
        }

        const saved = sessionStorage.getItem(SESSION_KEY);
        let user = null;

        if (saved) {
            const { data, error } = await getSupabaseClient().auth.getSession();
            if (error) {
                throw new Error(`Could not verify the Supabase session: ${error.message}`);
            }
            if (data.session) {
                user = await getProfileById(data.session.user.id);
                if (user.status !== "approved") {
                    const { error: signOutError } = await getSupabaseClient().auth.signOut();
                    if (signOutError) {
                        throw new Error(`Your account is awaiting approval, but sign-out failed: ${signOutError.message}`);
                    }
                    user = null;
                }
                sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
            } else {
                sessionStorage.removeItem(SESSION_KEY);
            }
        }

        if (!user) {
            clearElectionPrivateKey();
            sessionStorage.removeItem(SESSION_KEY);
            showLogin(app);
        } else if (user.role === "admin" || user.role === "staff") {
            if (user.role !== "admin") {
                clearElectionPrivateKey();
            }
            await showAdmin(app, user);
        } else {
            clearElectionPrivateKey();
            showDashboard(app, user);
        }
    } catch (error) {
        app.textContent = `Unable to load the application: ${error.message}`;
    }
}

window.addEventListener("eleksyon:navigate", renderApp);

initData().then(renderApp).catch((error) => {
    app.textContent = `Unable to initialize the application: ${error.message}`;
});