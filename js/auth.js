import {
    authenticateUser,
    registerUser,
    validatePasswordStrength,
    SESSION_KEY
} from "./candidates.js";
import { clearSessionActivity } from "./session-timeout.js";

export function showLogin(app, notice = "") {
    app.innerHTML = `
        <div class="login-wrapper">
            <div class="header"></div>

            <div class="login-container">
                <div class="logo-container">
                    <img
                        src="assets/images/ustplogo.png"
                        alt="USTP Logo"
                        class="logo"
                    >
                    <div class="eleksyon">
                        <h2>ELEKSYON 2026</h2>
                        <p>Let your voice be heard, vote now!</p>
                    </div>
                </div>

                <form id="loginForm">
                    <label for="studentId">Student ID</label>
                    <div class="input-container">
                        <i class="fa-solid fa-user"></i>
                        <input
                            type="text"
                            id="studentId"
                            placeholder="Student ID"
                            autocomplete="username"
                            required
                        >
                    </div>

                    <label for="password">Password</label>
                    <div class="input-container">
                        <i class="fa-solid fa-lock"></i>
                        <input
                            type="password"
                            id="password"
                            placeholder="Enter your password"
                            autocomplete="current-password"
                            required
                        >
                        <i class="fa-solid fa-eye" id="togglePassword"></i>
                    </div>

                    <p id="authError" class="auth-error"></p>

                    <button type="submit" id="loginSubmitBtn">SIGN IN</button>
                </form>

                <p>
                    Don't have an account?
                    <a href="#" id="registerLink">Register here</a>
                </p>
            </div>
        </div>
    `;

    const loginForm = document.getElementById("loginForm");
    const authError = document.getElementById("authError");
    const submitBtn = document.getElementById("loginSubmitBtn");
    if (notice) {
        authError.textContent = notice;
        authError.classList.add("auth-pending");
    }

    loginForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        authError.textContent = "";
        authError.classList.remove("auth-alert-box", "auth-pending");
        submitBtn.disabled = true;
        submitBtn.textContent = "VERIFYING...";

        const studentId = document.getElementById("studentId").value;
        const password = document.getElementById("password").value;

        let result;
        try {
            result = await authenticateUser(studentId, password);
        } catch (error) {
            authError.textContent = error.message;
            submitBtn.disabled = false;
            submitBtn.textContent = "SIGN IN";
            return;
        }

        submitBtn.disabled = false;
        submitBtn.textContent = "SIGN IN";

        if (!result.ok) {
            authError.textContent = result.message;
            if (result.pending) {
                authError.classList.add("auth-pending");
            } else if (result.sqliBlocked || result.locked) {
                authError.classList.add("auth-alert-box");
            }
            return;
        }

        clearSessionActivity(result.user.id);
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(result.user));
        window.dispatchEvent(new Event("eleksyon:navigate"));
    });

    const passwordInput = document.getElementById("password");
    const togglePassword = document.getElementById("togglePassword");

    togglePassword.addEventListener("click", function () {
        if (passwordInput.type === "password") {
            passwordInput.type = "text";
            togglePassword.classList.replace("fa-eye", "fa-eye-slash");
        } else {
            passwordInput.type = "password";
            togglePassword.classList.replace("fa-eye-slash", "fa-eye");
        }
    });

    document.getElementById("registerLink").addEventListener("click", (e) => {
        e.preventDefault();
        showRegister(app);
    });
}

function showRegister(app) {
    app.innerHTML = `
        <div class="login-wrapper register-mode">
            <div class="header"></div>

            <div class="login-container">
                <div class="logo-container">
                    <img
                        src="assets/images/ustplogo.png"
                        alt="USTP Logo"
                        class="logo"
                    >
                    <div class="eleksyon">
                        <h2>REGISTER</h2>
                        <p>Create your student voter account</p>
                    </div>
                </div>

                <form id="registerForm">
                    <label for="regName">Full Name</label>
                    <div class="input-container">
                        <i class="fa-solid fa-id-card"></i>
                        <input
                            type="text"
                            id="regName"
                            placeholder="Enter your full name"
                            required
                        >
                    </div>

                    <label for="regStudentId">Student ID</label>
                    <div class="input-container">
                        <i class="fa-solid fa-user"></i>
                        <input
                            type="text"
                            id="regStudentId"
                            placeholder="e.g. 20240002"
                            required
                        >
                    </div>

                    <label for="regPassword">Password</label>
                    <div class="input-container">
                        <i class="fa-solid fa-lock"></i>
                        <input
                            type="password"
                            id="regPassword"
                            placeholder="Create a strong password"
                            required
                        >
                        <i class="fa-solid fa-eye toggle-eye" id="toggleRegPassword"></i>
                    </div>

                    <div class="pw-rules" id="pwRules">
                        <span data-rule="length">8+ chars</span>
                        <span data-rule="upper">A-Z</span>
                        <span data-rule="lower">a-z</span>
                        <span data-rule="number">0-9</span>
                        <span data-rule="special">!@#$</span>
                    </div>

                    <p id="regError" class="auth-error"></p>

                    <button type="submit" id="regSubmitBtn">CREATE ACCOUNT</button>
                </form>

                <p>
                    Already have an account?
                    <a href="#" id="backToLogin">Sign in here</a>
                </p>
            </div>
        </div>
    `;

    const regPassword = document.getElementById("regPassword");
    const toggleRegPassword = document.getElementById("toggleRegPassword");
    const pwRules = document.getElementById("pwRules");
    const regError = document.getElementById("regError");
    const regSubmitBtn = document.getElementById("regSubmitBtn");
    const regAccountId = document.getElementById("regStudentId");

    regPassword.addEventListener("input", () => {
        const { checks } = validatePasswordStrength(regPassword.value);
        Object.entries(checks).forEach(([rule, passed]) => {
            const pill = pwRules.querySelector(`[data-rule="${rule}"]`);
            if (pill) pill.classList.toggle("passed", passed);
        });
    });

    toggleRegPassword.addEventListener("click", () => {
        if (regPassword.type === "password") {
            regPassword.type = "text";
            toggleRegPassword.classList.replace("fa-eye", "fa-eye-slash");
        } else {
            regPassword.type = "password";
            toggleRegPassword.classList.replace("fa-eye-slash", "fa-eye");
        }
    });

    document.getElementById("registerForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        regError.textContent = "";
        regError.classList.remove("auth-success");
        regSubmitBtn.disabled = true;
        regSubmitBtn.textContent = "CREATING...";

        let result;
        try {
            result = await registerUser({
                fullName: document.getElementById("regName").value,
                accountId: regAccountId.value,
                password: regPassword.value
            });
        } catch (error) {
            regError.textContent = error.message;
            regSubmitBtn.disabled = false;
            regSubmitBtn.textContent = "CREATE ACCOUNT";
            return;
        }

        regSubmitBtn.disabled = false;
        regSubmitBtn.textContent = "CREATE ACCOUNT";

        if (!result.ok) {
            regError.textContent = result.message;
            return;
        }

        regError.classList.add("auth-success");
        regError.textContent = result.message;
        document.getElementById("registerForm").reset();
        Object.keys(validatePasswordStrength("").checks).forEach((rule) => {
            pwRules.querySelector(`[data-rule="${rule}"]`)?.classList.remove("passed");
        });
    });

    document.getElementById("backToLogin").addEventListener("click", (e) => {
        e.preventDefault();
        showLogin(app);
    });
}