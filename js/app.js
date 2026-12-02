import { initData, SESSION_KEY } from "./candidates.js";
import { showLogin } from "./auth.js";
import { showDashboard } from "./dashboard.js";
import { showAdmin } from "./admin.js";

const app = document.getElementById("app");

function renderApp() {
    const saved = sessionStorage.getItem(SESSION_KEY);
    const user = saved ? JSON.parse(saved) : null;

    if (!user) {
        showLogin(app);
    } else if (user.role === "admin" || user.role === "staff") {
        showAdmin(app, user);
    } else {
        showDashboard(app, user);
    }
}

window.addEventListener("eleksyon:navigate", renderApp);

initData().then(renderApp);