export const POSITIONS = [
    "President",
    "Vice President",
    "Secretary",
    "Treasurer"
];

const KEYS = {
    USERS: "eleksyon_users",
    CANDIDATES: "eleksyon_candidates",
    VOTES: "eleksyon_votes"
};

export function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text ?? "";
    return div.innerHTML;
}

export function initData() {
    if (!localStorage.getItem(KEYS.USERS)) {
        const defaultUsers = [
            {
                studentId: "admin",
                fullName: "Election Administrator",
                password: "admin123",
                role: "admin"
            },
            {
                studentId: "20240001",
                fullName: "Juan Dela Cruz",
                password: "123456",
                role: "student"
            }
        ];
        localStorage.setItem(KEYS.USERS, JSON.stringify(defaultUsers));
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
}

// --- Users & Auth ---
export function getUsers() {
    return JSON.parse(localStorage.getItem(KEYS.USERS) || "[]");
}

export function registerUser({ studentId, fullName, password }) {
    const users = getUsers();
    const cleanId = studentId.trim();

    if (!cleanId || !fullName.trim() || !password) {
        return { ok: false, message: "All fields are required." };
    }

    const exists = users.some(
        (u) => u.studentId.toLowerCase() === cleanId.toLowerCase()
    );
    if (exists) {
        return { ok: false, message: "That Student ID is already registered." };
    }

    const newUser = {
        studentId: cleanId,
        fullName: fullName.trim(),
        password,
        role: "student"
    };

    users.push(newUser);
    localStorage.setItem(KEYS.USERS, JSON.stringify(users));
    return { ok: true, user: newUser };
}

export function authenticateUser(studentId, password) {
    const users = getUsers();
    const cleanId = studentId.trim().toLowerCase();
    return (
        users.find(
            (u) =>
                u.studentId.toLowerCase() === cleanId &&
                u.password === password
        ) || null
    );
}

// --- Candidates ---
export function getCandidates() {
    return JSON.parse(localStorage.getItem(KEYS.CANDIDATES) || "[]");
}

export function addCandidate({ name, position, party, platform }) {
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
    return newCandidate;
}

export function deleteCandidate(id) {
    const candidates = getCandidates().filter((c) => c.id !== id);
    localStorage.setItem(KEYS.CANDIDATES, JSON.stringify(candidates));
}

// --- Votes & Results ---
export function getVotes() {
    return JSON.parse(localStorage.getItem(KEYS.VOTES) || "[]");
}

export function hasUserVoted(studentId) {
    return getVotes().some((v) => v.studentId === studentId);
}

export function submitBallot(studentId, selections) {
    if (hasUserVoted(studentId)) {
        return { ok: false, message: "You have already voted." };
    }
    const votes = getVotes();
    votes.push({
        studentId,
        selections,
        timestamp: new Date().toISOString()
    });
    localStorage.setItem(KEYS.VOTES, JSON.stringify(votes));
    return { ok: true };
}

export function resetVotes() {
    localStorage.setItem(KEYS.VOTES, JSON.stringify([]));
}

export function getResultsByPosition() {
    const candidates = getCandidates();
    const votes = getVotes();

    return POSITIONS.map((position) => {
        const posCandidates = candidates.filter((c) => c.position === position);
        const counts = {};
        posCandidates.forEach((c) => (counts[c.id] = 0));

        let totalForPosition = 0;
        votes.forEach((vote) => {
            const chosenId = vote.selections[position];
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