const SESSION_TIMEOUT_MS = 15 * 60 * 1000;
const ACTIVITY_WRITE_INTERVAL_MS = 5000;
const LAST_ACTIVITY_PREFIX = "eleksyon_v2_last_activity_";

let activeCleanup;

function activityKey(userId) {
    return `${LAST_ACTIVITY_PREFIX}${userId}`;
}

function readLastActivity(key) {
    const stored = Number(localStorage.getItem(key));
    if (!Number.isFinite(stored) || stored <= 0) {
        return null;
    }
    return Math.min(stored, Date.now());
}

export function hasSessionTimedOut(userId) {
    const lastActivity = readLastActivity(activityKey(userId));
    return lastActivity !== null && Date.now() - lastActivity >= SESSION_TIMEOUT_MS;
}

export function clearSessionActivity(userId) {
    localStorage.removeItem(activityKey(userId));
}

export function stopSessionTimeout(clearActivity = false) {
    if (!activeCleanup) {
        return;
    }
    activeCleanup(clearActivity);
    activeCleanup = null;
}

export function startSessionTimeout(userId, onTimeout) {
    stopSessionTimeout();

    const key = activityKey(userId);
    const storedActivity = readLastActivity(key);
    const initialActivity = storedActivity === null ? Date.now() : storedActivity;
    let lastActivity = initialActivity;
    let lastStoredActivity = initialActivity;
    let timerId;
    let stopped = false;

    if (storedActivity === null) {
        localStorage.setItem(key, String(initialActivity));
    }

    function cleanup(clearActivity = false) {
        stopped = true;
        clearTimeout(timerId);
        document.removeEventListener("pointerdown", recordActivity);
        document.removeEventListener("pointermove", recordActivity);
        document.removeEventListener("keydown", recordActivity);
        document.removeEventListener("scroll", recordActivity);
        document.removeEventListener("touchstart", recordActivity);
        document.removeEventListener("visibilitychange", checkExpiry);
        window.removeEventListener("storage", handleStorage);
        if (clearActivity) {
            localStorage.removeItem(key);
        }
    }

    function expire() {
        if (stopped) {
            return;
        }
        cleanup();
        activeCleanup = null;
        Promise.resolve(onTimeout()).catch((error) => {
            console.error(`Session timeout sign-out failed: ${error.message}`);
        });
    }

    function scheduleExpiry() {
        if (stopped) {
            return;
        }
        clearTimeout(timerId);
        const sharedActivity = readLastActivity(key);
        if (sharedActivity !== null) {
            lastActivity = Math.max(lastActivity, sharedActivity);
        }
        const remaining = SESSION_TIMEOUT_MS - (Date.now() - lastActivity);
        if (remaining <= 0) {
            expire();
            return;
        }
        timerId = setTimeout(scheduleExpiry, remaining);
    }

    function recordActivity() {
        if (stopped) {
            return;
        }
        const now = Date.now();
        const sharedActivity = readLastActivity(key);
        const latestActivity = sharedActivity === null
            ? lastActivity
            : Math.max(lastActivity, sharedActivity);
        if (now - latestActivity >= SESSION_TIMEOUT_MS) {
            expire();
            return;
        }

        lastActivity = now;
        if (now - lastStoredActivity >= ACTIVITY_WRITE_INTERVAL_MS) {
            localStorage.setItem(key, String(now));
            lastStoredActivity = now;
        }
        scheduleExpiry();
    }

    function handleStorage(event) {
        if (event.key !== key || event.newValue === null) {
            return;
        }
        const sharedActivity = readLastActivity(key);
        if (sharedActivity === null) {
            return;
        }
        if (Date.now() - sharedActivity >= SESSION_TIMEOUT_MS) {
            expire();
            return;
        }
        lastActivity = Math.max(lastActivity, sharedActivity);
        lastStoredActivity = Math.max(lastStoredActivity, sharedActivity);
        scheduleExpiry();
    }

    function checkExpiry() {
        if (document.visibilityState === "visible") {
            scheduleExpiry();
        }
    }

    activeCleanup = cleanup;
    document.addEventListener("pointerdown", recordActivity);
    document.addEventListener("pointermove", recordActivity, { passive: true });
    document.addEventListener("keydown", recordActivity);
    document.addEventListener("scroll", recordActivity, { passive: true });
    document.addEventListener("touchstart", recordActivity, { passive: true });
    document.addEventListener("visibilitychange", checkExpiry);
    window.addEventListener("storage", handleStorage);
    scheduleExpiry();
}
