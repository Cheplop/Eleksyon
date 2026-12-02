export const POSITIONS = [
    "President",
    "Vice President",
    "Secretary",
    "Treasurer"
];

export const SESSION_KEY = "eleksyon_v2_session";

const KEYS = {
    USERS: "eleksyon_v2_users",
    CANDIDATES: "eleksyon_v2_candidates",
    VOTES: "eleksyon_v2_votes",
    AUDIT: "eleksyon_v2_audit",
    ALERTS: "eleksyon_v2_alerts",
    LOCKOUTS: "eleksyon_v2_lockouts",
    AES_KEY: "eleksyon_v2_aes_key"
};

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

// --- Helpers ---
export function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text ?? "";
    return div.innerHTML;
}

function bytesToBase64(bytes) {
    let binary = "";
    const arr = new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) {
        binary += String.fromCharCode(arr[i]);
    }
    return btoa(binary);
}

function base64ToBytes(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

// --- Security Feature #8: Input Validation & SQL Injection Detection ---
const SQLI_PATTERNS = [
    /('|")\s*(OR|AND)\s*['"]?\w+['"]?\s*=\s*['"]?\w+/i,
    /('\s*OR\b|\bOR\s+1\s*=\s*1)/i,
    /\b(UNION\s+SELECT|DROP\s+TABLE|DELETE\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|SELECT\s+.+\s+FROM)\b/i,
    /(--|\/\*|\*\/|;\s*(DROP|DELETE|SELECT|INSERT|UPDATE))/i,
    /['"];\s*$/i,
    /(<\s*script\b|javascript:|onerror\s*=|onload\s*=)/i
];

export function detectSuspiciousInput(value) {
    const str = String(value ?? "");
    return SQLI_PATTERNS.some((pattern) => pattern.test(str));
}

// --- Security Feature #2: Password Rules ---
export function validatePasswordStrength(password) {
    const pwd = String(password ?? "");
    const checks = {
        length: pwd.length >= 8,
        upper: /[A-Z]/.test(pwd),
        lower: /[a-z]/.test(pwd),
        number: /[0-9]/.test(pwd),
        special: /[^A-Za-z0-9]/.test(pwd)
    };
    const valid = Object.values(checks).every(Boolean);
    return { valid, checks };
}

// --- Security Feature #1: Salted Password Hashing (PBKDF2-SHA256) ---
async function hashPassword(password, saltB64 = null) {
    const salt = saltB64
        ? base64ToBytes(saltB64)
        : crypto.getRandomValues(new Uint8Array(16));

    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(password),
        "PBKDF2",
        false,
        ["deriveBits"]
    );

    const bits = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",
            salt,
            iterations: 100000,
            hash: "SHA-256"
        },
        keyMaterial,
        256
    );

    return {
        salt: bytesToBase64(salt),
        hash: bytesToBase64(bits)
    };
}

// --- Security Feature #6: AES-256-GCM Encryption ---
async function getOrCreateAesKey() {
    const saved = localStorage.getItem(KEYS.AES_KEY);
    if (saved) {
        const jwk = JSON.parse(saved);
        return crypto.subtle.importKey(
            "jwk",
            jwk,
            { name: "AES-GCM" },
            true,
            ["encrypt", "decrypt"]
        );
    }

    const key = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"]
    );
    const jwk = await crypto.subtle.exportKey("jwk", key);
    localStorage.setItem(KEYS.AES_KEY, JSON.stringify(jwk));
    return key;
}

async function encryptAES(plainText) {
    const key = await getOrCreateAesKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plainText);
    const cipherBuf = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        encoded
    );
    return {
        algorithm: "AES-256-GCM",
        iv: bytesToBase64(iv),
        ciphertext: bytesToBase64(cipherBuf)
    };
}

async function decryptAES(payload) {
    const key = await getOrCreateAesKey();
    const iv = base64ToBytes(payload.iv);
    const cipherBytes = base64ToBytes(payload.ciphertext);
    const plainBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        key,
        cipherBytes
    );
    return new TextDecoder().decode(plainBuf);
}

// --- Security Features #4 & #5: Audit Log & Intrusion Alerts ---
export function getAuditLogs() {
    return JSON.parse(localStorage.getItem(KEYS.AUDIT) || "[]");
}

function addAuditLog(actor, action, details, status = "OK") {
    const logs = getAuditLogs();
    logs.unshift({
        id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
        timestamp: new Date().toISOString(),
        actor: actor || "anonymous",
        action,
        details,
        status
    });
    localStorage.setItem(KEYS.AUDIT, JSON.stringify(logs.slice(0, 200)));
}

export function getIntrusionAlerts() {
    return JSON.parse(localStorage.getItem(KEYS.ALERTS) || "[]");
}

function addIntrusionAlert(type, severity, target, message) {
    const alerts = getIntrusionAlerts();
    alerts.unshift({
        id: "alrt_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
        timestamp: new Date().toISOString(),
        type,
        severity,
        target: target || "unknown",
        message,
        dismissed: false
    });
    localStorage.setItem(KEYS.ALERTS, JSON.stringify(alerts.slice(0, 100)));
}

export function dismissIntrusionAlert(alertId, actor) {
    if (actor?.role !== "admin") {
        addIntrusionAlert(
            "UNAUTHORIZED_ACCESS",
            "HIGH",
            actor?.studentId,
            "Non-admin attempted to dismiss an intrusion alert."
        );
        return { ok: false, message: "Only Administrators can dismiss alerts." };
    }
    const alerts = getIntrusionAlerts().map((a) =>
        a.id === alertId ? { ...a, dismissed: true } : a
    );
    localStorage.setItem(KEYS.ALERTS, JSON.stringify(alerts));
    addAuditLog(actor.studentId, "ALERT_DISMISSED", `Dismissed alert ${alertId}`);
    return { ok: true };
}

// --- Lockout Management ---
export function getLockouts() {
    return JSON.parse(localStorage.getItem(KEYS.LOCKOUTS) || "{}");
}

function saveLockouts(lockouts) {
    localStorage.setItem(KEYS.LOCKOUTS, JSON.stringify(lockouts));
}

export function unlockUserAccount(studentId, actor) {
    if (!actor || (actor.role !== "admin" && actor.role !== "staff")) {
        return { ok: false, message: "Unauthorized action." };
    }
    const lockouts = getLockouts();
    const key = studentId.toLowerCase();
    delete lockouts[key];
    saveLockouts(lockouts);
    addAuditLog(
        actor.studentId,
        "ACCOUNT_UNLOCKED",
        `Unlocked account "${studentId}" (${actor.role})`
    );
    return { ok: true };
}

// --- Initial Data Seeding ---
export async function initData() {
    await getOrCreateAesKey();

    if (!localStorage.getItem(KEYS.USERS)) {
        const seedAccounts = [
            {
                studentId: "admin",
                fullName: "Election Administrator",
                password: "Admin@2026",
                role: "admin"
            },
            {
                studentId: "staff",
                fullName: "COMELEC Poll Staff",
                password: "Staff@2026",
                role: "staff"
            },
            {
                studentId: "20240001",
                fullName: "Juan Dela Cruz",
                password: "Student@2026",
                role: "student"
            }
        ];

        const hashedUsers = [];
        for (const acc of seedAccounts) {
            const { salt, hash } = await hashPassword(acc.password);
            const encryptedIdentity = await encryptAES(
                JSON.stringify({
                    studentId: acc.studentId,
                    fullName: acc.fullName,
                    role: acc.role
                })
            );
            hashedUsers.push({
                studentId: acc.studentId,
                fullName: acc.fullName,
                role: acc.role,
                passwordSalt: salt,
                passwordHash: hash,
                encryptedIdentity,
                createdAt: new Date().toISOString()
            });
        }
        localStorage.setItem(KEYS.USERS, JSON.stringify(hashedUsers));
    }

    if (!localStorage.getItem(KEYS.CANDIDATES)) {
        const defaultCandidates = [
            {
                id: "c1",
                name: "Maria Santos",
                position: "President",
                party: "Trailblazer Party",
                platform: "Expanded campus Wi-Fi and transparent student council budgeting."
            },
            {
                id: "c2",
                name: "Carlos Reyes",
                position: "President",
                party: "Unity Party",
                platform: "24/7 study hubs and stronger industry-internship linkages."
            },
            {
                id: "c3",
                name: "Angela Lim",
                position: "Vice President",
                party: "Trailblazer Party",
                platform: "Faster student organization accreditation and funding."
            },
            {
                id: "c4",
                name: "Miguel Bautista",
                position: "Vice President",
                party: "Unity Party",
                platform: "Mental health support programs and peer tutoring centers."
            },
            {
                id: "c5",
                name: "Sofia Mendoza",
                position: "Secretary",
                party: "Trailblazer Party",
                platform: "Public digital archive for all council minutes and resolutions."
            },
            {
                id: "c6",
                name: "Paolo Villanueva",
                position: "Secretary",
                party: "Unity Party",
                platform: "Automated campus announcements and student concern tracking."
            },
            {
                id: "c7",
                name: "Hannah Garcia",
                position: "Treasurer",
                party: "Trailblazer Party",
                platform: "Monthly audited financial reports posted online."
            },
            {
                id: "c8",
                name: "Liam Torres",
                position: "Treasurer",
                party: "Unity Party",
                platform: "More funding grants for student research and hackathons."
            }
        ];
        localStorage.setItem(KEYS.CANDIDATES, JSON.stringify(defaultCandidates));
    }

    if (!localStorage.getItem(KEYS.VOTES)) {
        localStorage.setItem(KEYS.VOTES, JSON.stringify([]));
    }
    if (!localStorage.getItem(KEYS.ALERTS)) {
        localStorage.setItem(KEYS.ALERTS, JSON.stringify([]));
    }
    if (!localStorage.getItem(KEYS.LOCKOUTS)) {
        localStorage.setItem(KEYS.LOCKOUTS, JSON.stringify({}));
    }
    if (!localStorage.getItem(KEYS.AUDIT)) {
        localStorage.setItem(KEYS.AUDIT, JSON.stringify([]));
        addAuditLog(
            "system",
            "SYSTEM_INIT",
            "Initialized ELEKSYON 2026 with PBKDF2 salted hashing and AES-256-GCM encryption."
        );
    }
}

// --- Users & Authentication ---
export function getUsers() {
    return JSON.parse(localStorage.getItem(KEYS.USERS) || "[]");
}

export async function registerUser({ studentId, fullName, password }) {
    const cleanId = String(studentId ?? "").trim();
    const cleanName = String(fullName ?? "").trim();

    if (detectSuspiciousInput(cleanId) || detectSuspiciousInput(cleanName)) {
        addAuditLog(cleanId || "anonymous", "SQLI_BLOCKED", "Blocked suspicious payload during registration.", "BLOCKED");
        addIntrusionAlert(
            "SQL_INJECTION_BLOCKED",
            "HIGH",
            cleanId || "registration-form",
            `Blocked SQLi/XSS input attempt during registration: "${cleanId || cleanName}"`
        );
        return {
            ok: false,
            message: "Security Alert: Suspicious input / SQL injection pattern blocked."
        };
    }

    if (!/^[a-zA-Z0-9_-]{3,20}$/.test(cleanId)) {
        return {
            ok: false,
            message: "Student ID must be 3–20 characters (letters, numbers, dash, or underscore only)."
        };
    }

    if (cleanName.length < 2) {
        return { ok: false, message: "Please enter your full name." };
    }

    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
        return {
            ok: false,
            message: "Password must be at least 8 characters with uppercase, lowercase, number, and symbol."
        };
    }

    const users = getUsers();
    if (users.some((u) => u.studentId.toLowerCase() === cleanId.toLowerCase())) {
        return { ok: false, message: "That Student ID is already registered." };
    }

    const { salt, hash } = await hashPassword(password);
    const encryptedIdentity = await encryptAES(
        JSON.stringify({ studentId: cleanId, fullName: cleanName, role: "student" })
    );

    const newUser = {
        studentId: cleanId,
        fullName: cleanName,
        role: "student",
        passwordSalt: salt,
        passwordHash: hash,
        encryptedIdentity,
        createdAt: new Date().toISOString()
    };

    users.push(newUser);
    localStorage.setItem(KEYS.USERS, JSON.stringify(users));
    addAuditLog(cleanId, "REGISTER", `Registered new student voter (${cleanName}).`);

    return {
        ok: true,
        user: { studentId: newUser.studentId, fullName: newUser.fullName, role: newUser.role }
    };
}

export async function authenticateUser(studentId, password) {
    const rawId = String(studentId ?? "").trim();
    const rawPwd = String(password ?? "");
    const key = rawId.toLowerCase();

    // Check for SQL injection / XSS payloads first
    if (detectSuspiciousInput(rawId) || detectSuspiciousInput(rawPwd)) {
        addAuditLog(rawId || "anonymous", "SQLI_BLOCKED", `Blocked SQLi payload on Login screen.`, "BLOCKED");
        addIntrusionAlert(
            "SQL_INJECTION_BLOCKED",
            "HIGH",
            rawId || "login-form",
            `SQL injection / script payload blocked on Login form: "${rawId}"`
        );
        return {
            ok: false,
            sqliBlocked: true,
            message: "Security Alert: Suspicious input / SQL injection attempt detected and blocked."
        };
    }

    // Check account lockout status
    const lockouts = getLockouts();
    const record = lockouts[key];
    if (record?.lockedUntil && Date.now() < record.lockedUntil) {
        const minsLeft = Math.ceil((record.lockedUntil - Date.now()) / 60000);
        addAuditLog(rawId, "LOCKED_LOGIN_ATTEMPT", `Login rejected; account locked (${minsLeft}m left).`, "BLOCKED");
        return {
            ok: false,
            locked: true,
            message: `Account locked due to 5 failed attempts. Try again in ${minsLeft} minute(s) or contact COMELEC Staff.`
        };
    }

    const users = getUsers();
    const user = users.find((u) => u.studentId.toLowerCase() === key);
    let isValid = false;

    if (user) {
        const computed = await hashPassword(rawPwd, user.passwordSalt);
        isValid = computed.hash === user.passwordHash;
    }

    if (!isValid) {
        const attempts = (record?.attempts || 0) + 1;
        if (attempts >= MAX_FAILED_ATTEMPTS) {
            lockouts[key] = {
                attempts,
                lockedUntil: Date.now() + LOCKOUT_MS
            };
            saveLockouts(lockouts);
            addAuditLog(rawId, "ACCOUNT_LOCKED", `Locked for 15 minutes after ${attempts} failed logins.`, "ALERT");
            addIntrusionAlert(
                "BRUTE_FORCE_LOCKOUT",
                "HIGH",
                rawId,
                `Account "${rawId}" locked after ${attempts} consecutive failed login attempts.`
            );
            return {
                ok: false,
                locked: true,
                message: "Account locked for 15 minutes after 5 failed login attempts. An intrusion alert has been logged."
            };
        }

        lockouts[key] = { attempts, lockedUntil: null };
        saveLockouts(lockouts);
        const remaining = MAX_FAILED_ATTEMPTS - attempts;
        addAuditLog(rawId, "LOGIN_FAILED", `Invalid credentials (${attempts}/${MAX_FAILED_ATTEMPTS} attempts).`, "FAILED");
        return {
            ok: false,
            message: `Invalid Student ID or password. ${remaining} attempt(s) left before lockout.`
        };
    }

    // Clear lockout on success
    if (lockouts[key]) {
        delete lockouts[key];
        saveLockouts(lockouts);
    }

    addAuditLog(user.studentId, "LOGIN_SUCCESS", `Signed in as ${user.role}.`);
    return {
        ok: true,
        user: {
            studentId: user.studentId,
            fullName: user.fullName,
            role: user.role
        }
    };
}

// --- Candidates (RBAC Protected) ---
export function getCandidates() {
    return JSON.parse(localStorage.getItem(KEYS.CANDIDATES) || "[]");
}

export function addCandidate({ name, position, party, platform }, actor) {
    if (actor?.role !== "admin") {
        addAuditLog(actor?.studentId, "UNAUTHORIZED_ACTION", "Attempted to add candidate without Admin role.", "BLOCKED");
        addIntrusionAlert("PRIVILEGE_ESCALATION", "HIGH", actor?.studentId, "Non-admin attempted to add a candidate.");
        return { ok: false, message: "Access Denied: Only Administrators can add candidates." };
    }

    if (
        detectSuspiciousInput(name) ||
        detectSuspiciousInput(party) ||
        detectSuspiciousInput(platform)
    ) {
        addAuditLog(actor.studentId, "SQLI_BLOCKED", "Blocked suspicious input in Add Candidate form.", "BLOCKED");
        addIntrusionAlert(
            "SQL_INJECTION_BLOCKED",
            "HIGH",
            actor.studentId,
            `Blocked SQLi/XSS input in Add Candidate form: "${name}"`
        );
        return {
            ok: false,
            message: "Security Alert: Suspicious input / SQL injection pattern blocked."
        };
    }

    const candidates = getCandidates();
    const newCandidate = {
        id: "c" + Date.now(),
        name: name.trim(),
        position,
        party: party.trim() || "Independent",
        platform: platform.trim() || "No platform provided."
    };
    candidates.push(newCandidate);
    localStorage.setItem(KEYS.CANDIDATES, JSON.stringify(candidates));
    addAuditLog(actor.studentId, "CANDIDATE_ADDED", `Added ${newCandidate.name} (${newCandidate.position}).`);
    return { ok: true, candidate: newCandidate };
}

export function deleteCandidate(id, actor) {
    if (actor?.role !== "admin") {
        addIntrusionAlert("PRIVILEGE_ESCALATION", "HIGH", actor?.studentId, "Non-admin attempted to delete a candidate.");
        return { ok: false, message: "Access Denied: Only Administrators can remove candidates." };
    }
    const existing = getCandidates().find((c) => c.id === id);
    const candidates = getCandidates().filter((c) => c.id !== id);
    localStorage.setItem(KEYS.CANDIDATES, JSON.stringify(candidates));
    addAuditLog(actor.studentId, "CANDIDATE_REMOVED", `Removed candidate ${existing?.name || id}.`);
    return { ok: true };
}

// --- Encrypted Votes & Results ---
export function getVotes() {
    return JSON.parse(localStorage.getItem(KEYS.VOTES) || "[]");
}

export function hasUserVoted(studentId) {
    return getVotes().some((v) => v.studentId === studentId);
}

export async function submitBallot(studentId, selections) {
    if (hasUserVoted(studentId)) {
        addAuditLog(studentId, "DUPLICATE_VOTE_BLOCKED", "Blocked repeat ballot submission.", "BLOCKED");
        return { ok: false, message: "You have already voted." };
    }

    const encryptedBallot = await encryptAES(JSON.stringify(selections));
    const votes = getVotes();
    votes.push({
        id: "b" + Date.now(),
        studentId,
        encryptedBallot,
        timestamp: new Date().toISOString()
    });
    localStorage.setItem(KEYS.VOTES, JSON.stringify(votes));
    addAuditLog(studentId, "BALLOT_CAST", "Submitted AES-256-GCM encrypted official ballot.");
    return { ok: true };
}

export function resetVotes(actor) {
    if (actor?.role !== "admin") {
        addIntrusionAlert("PRIVILEGE_ESCALATION", "HIGH", actor?.studentId, "Non-admin attempted to reset all votes.");
        return { ok: false, message: "Access Denied: Only Administrators can reset votes." };
    }
    localStorage.setItem(KEYS.VOTES, JSON.stringify([]));
    addAuditLog(actor.studentId, "VOTES_RESET", "Cleared all cast ballots.", "ALERT");
    return { ok: true };
}

export async function getResultsByPosition() {
    const candidates = getCandidates();
    const votes = getVotes();

    const decryptedBallots = [];
    for (const vote of votes) {
        try {
            const plain = await decryptAES(vote.encryptedBallot);
            decryptedBallots.push(JSON.parse(plain));
        } catch {
            // Skip corrupted ballot records
        }
    }

    return POSITIONS.map((position) => {
        const posCandidates = candidates.filter((c) => c.position === position);
        const counts = {};
        posCandidates.forEach((c) => (counts[c.id] = 0));

        let totalForPosition = 0;
        decryptedBallots.forEach((selections) => {
            const chosenId = selections[position];
            if (chosenId && counts[chosenId] !== undefined) {
                counts[chosenId]++;
                totalForPosition++;
            }
        });

        const ranked = posCandidates
            .map((c) => ({
                ...c,
                votes: counts[c.id],
                percent:
                    totalForPosition > 0
                        ? Math.round((counts[c.id] / totalForPosition) * 100)
                        : 0
            }))
            .sort((a, b) => b.votes - a.votes);

        return { position, totalForPosition, candidates: ranked };
    });
}

// --- Security Feature #7: Backup & Restore ---
export function exportBackupData(actor) {
    if (actor?.role !== "admin") {
        return { ok: false, message: "Access Denied: Only Administrators can create backups." };
    }

    const payload = {
        version: "eleksyon-v2",
        exportedAt: new Date().toISOString(),
        exportedBy: actor.studentId,
        data: {
            users: getUsers(),
            candidates: getCandidates(),
            votes: getVotes(),
            audit: getAuditLogs(),
            alerts: getIntrusionAlerts(),
            lockouts: getLockouts(),
            aesKey: JSON.parse(localStorage.getItem(KEYS.AES_KEY) || "null")
        }
    };

    addAuditLog(actor.studentId, "BACKUP_CREATED", "Exported full election backup JSON.");
    return { ok: true, json: JSON.stringify(payload, null, 2) };
}

export function restoreBackupData(jsonText, actor) {
    if (actor?.role !== "admin") {
        return { ok: false, message: "Access Denied: Only Administrators can restore backups." };
    }

    try {
        const parsed = JSON.parse(jsonText);
        if (
            parsed?.version !== "eleksyon-v2" ||
            !parsed?.data ||
            !Array.isArray(parsed.data.users) ||
            !Array.isArray(parsed.data.candidates) ||
            !Array.isArray(parsed.data.votes) ||
            !parsed.data.aesKey
        ) {
            return { ok: false, message: "Invalid or corrupted ELEKSYON 2026 backup file." };
        }

        localStorage.setItem(KEYS.AES_KEY, JSON.stringify(parsed.data.aesKey));
        localStorage.setItem(KEYS.USERS, JSON.stringify(parsed.data.users));
        localStorage.setItem(KEYS.CANDIDATES, JSON.stringify(parsed.data.candidates));
        localStorage.setItem(KEYS.VOTES, JSON.stringify(parsed.data.votes));
        localStorage.setItem(KEYS.AUDIT, JSON.stringify(parsed.data.audit || []));
        localStorage.setItem(KEYS.ALERTS, JSON.stringify(parsed.data.alerts || []));
        localStorage.setItem(KEYS.LOCKOUTS, JSON.stringify(parsed.data.lockouts || {}));

        addAuditLog(
            actor.studentId,
            "BACKUP_RESTORED",
            `Restored election snapshot exported at ${parsed.exportedAt}.`
        );
        return { ok: true, exportedAt: parsed.exportedAt };
    } catch {
        return { ok: false, message: "Could not read backup file. Make sure it is valid JSON." };
    }
}

// --- Candidates View Renderer ---
export function renderCandidates(container) {
    const candidates = getCandidates();

    const sectionsHtml = POSITIONS.map((position) => {
        const list = candidates.filter((c) => c.position === position);
        if (list.length === 0) return "";

        const cardsHtml = list
            .map(
                (c) => `
                <div class="candidate-card">
                    <div class="candidate-avatar">
                        <i class="fa-solid fa-user-tie"></i>
                    </div>
                    <div class="candidate-info">
                        <h4>${escapeHtml(c.name)}</h4>
                        <span class="party-badge">${escapeHtml(c.party)}</span>
                        <p>${escapeHtml(c.platform)}</p>
                    </div>
                </div>
            `
            )
            .join("");

        return `
            <div class="position-group">
                <h3 class="position-title">${escapeHtml(position)}</h3>
                <div class="candidate-grid">${cardsHtml}</div>
            </div>
        `;
    }).join("");

    container.innerHTML = `
        <div class="portal-card">
            <h2>Official Candidates</h2>
            <p class="portal-subtitle">Review each candidate's partylist and platform before casting your ballot.</p>
            ${sectionsHtml || "<p>No candidates have been added yet.</p>"}
        </div>
    `;
}