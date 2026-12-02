import { authenticateUser, registerUser } from "./candidates.js";

export function showLogin(app) {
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
                            placeholder="Enter your student ID"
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
                            required
                        >
                        <i class="fa-solid fa-eye" id="togglePassword"></i>
                    </div>

                    <p id="authError" class="auth-error"></p>

                    <button type="submit">SIGN IN</button>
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

    loginForm.addEventListener("submit", function (event) {
        event.preventDefault();

        const studentId = document.getElementById("studentId").value;
        const password = document.getElementById("password").value;

        const user = authenticateUser(studentId, password);
        if (!user) {
            authError.textContent = "Invalid Student ID or password.";
            return;
        }

        sessionStorage.setItem("eleksyon_user", JSON.stringify(user));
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
                            placeholder="Create a password"
                            minlength="4"
                            required
                        >
                    </div>

                    <p id="regError" class="auth-error"></p>

                    <button type="submit">CREATE ACCOUNT</button>
                </form>

                <p>
                    Already have an account?
                    <a href="#" id="backToLogin">Sign in here</a>
                </p>
            </div>
        </div>
    `;

    document.getElementById("registerForm").addEventListener("submit", (e) => {
        e.preventDefault();
        const result = registerUser({
            fullName: document.getElementById("regName").value,
            studentId: document.getElementById("regStudentId").value,
            password: document.getElementById("regPassword").value
        });

        if (!result.ok) {
            document.getElementById("regError").textContent = result.message;
            return;
        }

        sessionStorage.setItem("eleksyon_user", JSON.stringify(result.user));
        window.dispatchEvent(new Event("eleksyon:navigate"));
    });

    document.getElementById("backToLogin").addEventListener("click", (e) => {
        e.preventDefault();
        showLogin(app);
    });
}