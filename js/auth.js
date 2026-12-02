import * as S from "./store.js";
import { esc } from "./ui.js";

export function showLogin(app, done) {
    let mode = "login", err = "";

    const draw = () => {
        const reg = mode === "register";
        app.innerHTML = `
        <div class="login-wrapper">

            <div class="header"></div>

            <div class="login-container">

                <div class="logo-container">
                    <img src="assets/images/ustplogo.png" alt="USTP Logo" class="logo">

                    <div class="eleksyon">
                        <h2>ELEKSYON 2026</h2>
                        <p>Let your voice be heard, vote now!</p>
                    </div>
                </div>

                <form id="loginForm" novalidate>

                    ${reg ? `
                    <label for="fullName">Full name</label>
                    <div class="input-container">
                        <i class="fa-solid fa-id-card"></i>
                        <input type="text" id="fullName" placeholder="Enter your full name" required>
                    </div>` : ""}

                    <label for="studentId">Student ID</label>
                    <div class="input-container">
                        <i class="fa-solid fa-user"></i>
                        <input type="text" id="studentId" placeholder="Enter your student ID" required>
                    </div>

                    <label for="password">Password</label>
                    <div class="input-container">
                        <i class="fa-solid fa-lock"></i>
                        <input type="password" id="password" placeholder="Enter your password" required>
                        <i class="fa-solid fa-eye" id="togglePassword"></i>
                    </div>

                    ${err ? `<p class="login-error" role="alert">${esc(err)}</p>` : ""}

                    <button type="submit">${reg ? "REGISTER" : "SIGN IN"}</button>

                </form>

                <p>
                    ${reg ? "Already have an account?" : "Don't have an account?"}
                    <a href="#" id="registerLink">${reg ? "Sign in" : "Register here"}</a>
                </p>

            </div>

        </div>`;

        const $ = id => document.getElementById(id);

        $("registerLink").onclick = e => { e.preventDefault(); mode = reg ? "login" : "register"; err = ""; draw(); };

        // Password visibility toggle
        $("togglePassword").onclick = () => {
            const hidden = $("password").type === "password";
            $("password").type = hidden ? "text" : "password";
            $("togglePassword").classList.replace(hidden ? "fa-eye" : "fa-eye-slash", hidden ? "fa-eye-slash" : "fa-eye");
        };

        $("loginForm").onsubmit = e => {
            e.preventDefault();
            const id = $("studentId").value, pw = $("password").value;
            if (!id.trim() || !pw || (reg && !$("fullName").value.trim())) { err = "Fill in every field to continue."; return draw(); }
            if (reg) err = S.register(id, $("fullName").value, pw) || "";
            else err = S.login(id, pw) ? "" : "Student ID or password is incorrect.";
            err ? draw() : done();
        };
    };
    draw();
}
