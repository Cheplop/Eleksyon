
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

                        <i class="fa-solid fa-eye"
                           id="togglePassword">
                        </i>
                    </div>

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

    loginForm.addEventListener("submit", function (event) {
        event.preventDefault();

        const studentId = document.getElementById("studentId").value;
        const password = document.getElementById("password").value;

        console.log("Student ID:", studentId);
        console.log("Password entered");

        alert("Login form submitted!");
    });

    // Password visibility toggle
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
}
