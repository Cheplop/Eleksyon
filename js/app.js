import { initData } from "./candidates.js";
import { showLogin } from "./auth.js";
import { showDashboard } from "./dashboard.js";
import { showAdmin } from "./admin.js";

const app = document.getElementById("app");

initData();

function renderApp() {
    const saved = sessionStorage.getItem("eleksyon_user");
    const user = saved ? JSON.parse(saved) : null;

    if (!user) {
        showLogin(app);
    } else if (user.role === "admin") {
        showAdmin(app, user);
    } else {
        showDashboard(app, user);
    }
}

window.addEventListener("eleksyon:navigate", renderApp);
renderApp();