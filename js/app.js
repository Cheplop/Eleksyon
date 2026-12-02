import { me } from "./store.js";
import { showLogin } from "./auth.js";
import { showDashboard } from "./dashboard.js";

const app = document.getElementById("app");
const boot = () => {
    // The original dark photo background belongs to the login screen only
    document.body.classList.toggle("login-page", !me());
    me() ? showDashboard(app, boot) : showLogin(app, boot);
};
boot();
