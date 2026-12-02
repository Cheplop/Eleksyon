// Demo data layer. Saves to localStorage so the app works without a backend.
// Replace these functions with API calls when a server is added.
const KEY = "eleksyon.db", SES = "eleksyon.session";
const names = ["Ana Reyes", "Ben Cabrera", "Cathy Uy", "Dan Villanueva", "Ella Go", "Faith Lagumbay", "Gio Pacaña", "Hannah Ong", "Ian Bacalso", "Joy Tabamo", "Kyle Salas"];

function seed() {
    const positions = [
        { id: "p1", name: "President", candidates: [
            { id: "c1", name: "Maria Santos", party: "Alab", course: "BSIT 4", plat: "Faster enrollment, free campus Wi-Fi, and open student budget reports." },
            { id: "c2", name: "Rafael Dizon", party: "Bagong Sigla", course: "BSEE 3", plat: "More study spaces and cheaper canteen meals." },
            { id: "c3", name: "Aira Lumapas", party: "Independent", course: "BSCS 4", plat: "A student helpdesk that answers within 24 hours." } ] },
        { id: "p2", name: "Vice president", candidates: [
            { id: "c4", name: "Joshua Tan", party: "Alab", course: "BSIT 3", plat: "Monthly town halls in every college." },
            { id: "c5", name: "Bea Quirante", party: "Bagong Sigla", course: "BSBA 4", plat: "Support for student-run businesses on campus." } ] },
        { id: "p3", name: "Secretary", candidates: [
            { id: "c6", name: "Carlo Mendoza", party: "Alab", course: "BSIT 2", plat: "Public minutes within 48 hours of every meeting." },
            { id: "c7", name: "Nina Abellana", party: "Independent", course: "BSCE 3", plat: "One calendar for all org events." },
            { id: "c8", name: "Paolo Ruiz", party: "Bagong Sigla", course: "BSCS 2", plat: "A simple suggestion box with tracked replies." } ] } ];
    const users = [
        { id: "admin", name: "COMELEC Officer", pw: "admin123", role: "admin" },
        { id: "2026-0001", name: "Juan Dela Cruz", pw: "vote123", role: "voter" },
        ...names.map((n, i) => ({ id: `2026-${String(i + 2).padStart(4, "0")}`, name: n, pw: "vote123", role: "voter" })) ];
    const voted = users.slice(2, 9).map(u => u.id);
    const ballots = voted.map((_, i) => Object.fromEntries(positions.map((p, j) => [p.id, p.candidates[(i * (j + 2) + j) % p.candidates.length].id])));
    return { title: "Student Council Election 2026", status: "open", users, positions, voted, ballots };
}
let db = JSON.parse(localStorage.getItem(KEY) || "null") || seed();
const save = () => localStorage.setItem(KEY, JSON.stringify(db));

export const get = () => db;
export const me = () => db.users.find(u => u.id === sessionStorage.getItem(SES));
export const logout = () => sessionStorage.removeItem(SES);
export const hasVoted = id => db.voted.includes(id);
export function login(id, pw) {
    const u = db.users.find(u => u.id === id.trim() && u.pw === pw);
    if (u) sessionStorage.setItem(SES, u.id);
    return u;
}
export function register(id, name, pw) {
    id = id.trim();
    if (db.users.some(u => u.id === id)) return "That student ID is already registered.";
    db.users.push({ id, name: name.trim(), pw, role: "voter" });
    save();
    sessionStorage.setItem(SES, id);
}
export function cast(id, picks) {
    if (db.status !== "open" || hasVoted(id)) return false;
    db.voted.push(id); // who voted and what they chose are stored apart, so ballots stay secret
    db.ballots.push(picks);
    save();
    return true;
}
export const tally = () => db.positions.map(p => {
    const candidates = p.candidates.map(c => ({ ...c, votes: db.ballots.filter(b => b[p.id] === c.id).length }));
    return { ...p, candidates, total: candidates.reduce((a, c) => a + c.votes, 0) };
});
export const setStatus = s => { db.status = s; save(); };
export function reset() { db.voted = []; db.ballots = []; db.status = "upcoming"; save(); }
export function addCandidate(pid, c) {
    db.positions.find(p => p.id === pid).candidates.push({ id: "c" + Date.now(), ...c });
    save();
}
export function removeCandidate(pid, cid) {
    const p = db.positions.find(p => p.id === pid);
    p.candidates = p.candidates.filter(c => c.id !== cid);
    save();
}
export function addPosition(name) { db.positions.push({ id: "p" + Date.now(), name, candidates: [] }); save(); }
