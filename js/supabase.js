import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

let client;

export function isSupabaseConfigured() {
    return Boolean(
        SUPABASE_URL &&
        SUPABASE_PUBLISHABLE_KEY &&
        !SUPABASE_URL.includes("YOUR_") &&
        !SUPABASE_PUBLISHABLE_KEY.includes("YOUR_")
    );
}

export function getSupabaseClient() {
    if (!isSupabaseConfigured()) {
        throw new Error("Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local, then restart Vite.");
    }

    if (!client) {
        client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    }
    return client;
}

export async function getProfiles() {
    const pageSize = 500;
    const profiles = [];
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await getSupabaseClient()
            .from("profiles")
            .select("id, login_id, student_id, account_type, full_name, role, status, created_at")
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(offset, offset + pageSize - 1);

        if (error) {
            throw new Error(`Could not load Supabase profiles: ${error.message}`);
        }
        profiles.push(...data);
        if (data.length < pageSize) {
            break;
        }
    }

    return profiles.map((profile) => ({
        id: profile.id,
        loginId: profile.login_id,
        studentId: profile.student_id || profile.login_id,
        studentDatabaseId: profile.student_id,
        accountType: profile.account_type,
        fullName: profile.full_name,
        role: profile.role,
        status: profile.status,
        createdAt: profile.created_at
    }));
}

export async function getProfileById(id) {
    const { data, error } = await getSupabaseClient()
        .from("profiles")
        .select("id, login_id, student_id, account_type, full_name, role, status")
        .eq("id", id)
        .single();

    if (error) {
        throw new Error(`Could not load your Supabase profile: ${error.message}`);
    }

    return {
        id: data.id,
        loginId: data.login_id,
        studentId: data.student_id || data.login_id,
        accountType: data.account_type,
        fullName: data.full_name,
        role: data.role,
        status: data.status
    };
}

export async function approveProfile(profileId) {
    const { data, error } = await getSupabaseClient()
        .from("profiles")
        .update({ status: "approved" })
        .eq("id", profileId)
        .eq("role", "student")
        .eq("status", "pending")
        .select("login_id")
        .single();

    if (error) {
        throw new Error(`Could not approve this account: ${error.message}`);
    }

    return data.login_id;
}

export async function getIntrusionAlerts({ all = false } = {}) {
    const pageSize = 500;
    const alerts = [];
    for (let offset = 0; ; offset += pageSize) {
        let query = getSupabaseClient()
            .from("intrusion_alerts")
            .select("id, created_at, type, severity, target, message, dismissed, dismissed_at, dismissed_by, created_by")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false });
        query = all
            ? query.range(offset, offset + pageSize - 1)
            : query.limit(100);

        const { data, error } = await query;
        if (error) {
            throw new Error(`Could not load Supabase intrusion alerts: ${error.message}`);
        }
        alerts.push(...data);
        if (!all || data.length < pageSize) {
            break;
        }
    }

    return alerts.map((alert) => ({
        id: alert.id,
        timestamp: alert.created_at,
        type: alert.type,
        severity: alert.severity,
        target: alert.target,
        message: alert.message,
        dismissed: alert.dismissed,
        dismissedAt: alert.dismissed_at,
        dismissedBy: alert.dismissed_by,
        createdBy: alert.created_by
    }));
}

export async function createIntrusionAlert({ type, severity, target, message }) {
    const { error } = await getSupabaseClient()
        .from("intrusion_alerts")
        .insert({
            type,
            severity,
            target: String(target || "unknown").slice(0, 200),
            message: String(message).slice(0, 1000)
        });

    if (error) {
        throw new Error(`Could not save Supabase intrusion alert: ${error.message}`);
    }
}

export async function dismissSupabaseIntrusionAlert(alertId, actorId) {
    const { data, error } = await getSupabaseClient()
        .from("intrusion_alerts")
        .update({
            dismissed: true,
            dismissed_at: new Date().toISOString(),
            dismissed_by: actorId
        })
        .eq("id", alertId)
        .eq("dismissed", false)
        .select("id")
        .maybeSingle();

    if (error) {
        throw new Error(`Could not dismiss Supabase intrusion alert: ${error.message}`);
    }
    if (!data) {
        throw new Error("This intrusion alert was already dismissed or no longer exists.");
    }
}

export async function restoreSupabaseIntrusionAlerts(alerts) {
    if (!alerts.length) {
        return;
    }

    const records = alerts.map((alert) => ({
        id: String(alert.id),
        created_at: alert.timestamp,
        type: alert.type,
        severity: alert.severity,
        target: String(alert.target || "unknown").slice(0, 200),
        message: String(alert.message).slice(0, 1000),
        dismissed: Boolean(alert.dismissed),
        dismissed_at: alert.dismissed ? alert.dismissedAt || alert.timestamp : null,
        dismissed_by: alert.dismissedBy || null
    }));
    const { error } = await getSupabaseClient()
        .from("intrusion_alerts")
        .upsert(records, { onConflict: "id" });

    if (error) {
        throw new Error(`Could not restore Supabase intrusion alerts: ${error.message}`);
    }
}

export function subscribeToIntrusionAlerts(onChange, onError) {
    return getSupabaseClient()
        .channel("intrusion-alerts")
        .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "intrusion_alerts" },
            onChange
        )
        .subscribe((status, error) => {
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                onError(new Error(error?.message || `Supabase Realtime status: ${status}`));
            }
        });
}

export function removeIntrusionAlertsSubscription(channel) {
    return getSupabaseClient().removeChannel(channel);
}

export async function getAnnouncements({ all = false } = {}) {
    const pageSize = 500;
    const announcements = [];
    for (let offset = 0; ; offset += pageSize) {
        let query = getSupabaseClient()
            .from("announcements")
            .select("id, title, body, created_at, created_by, is_final_result")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false });
        query = all
            ? query.range(offset, offset + pageSize - 1)
            : query.limit(100);

        const { data, error } = await query;
        throwDatabaseError("Could not load announcements", error);
        announcements.push(...data);
        if (!all || data.length < pageSize) {
            break;
        }
    }

    return announcements.map((announcement) => ({
        id: announcement.id,
        title: announcement.title,
        body: announcement.body,
        createdAt: announcement.created_at,
        createdBy: announcement.created_by,
        isFinalResult: announcement.is_final_result,
        electionId: announcement.election_id
    }));
}

export async function createAnnouncement({ title, body }) {
    const supabase = getSupabaseClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    throwDatabaseError("Could not verify the user publishing this announcement", userError);
    if (!userData.user) {
        throw new Error("Could not publish announcement: no signed-in user.");
    }

    const { error } = await supabase
        .from("announcements")
        .insert({
            title: title.trim(),
            body: body.trim(),
            created_by: userData.user.id
        });
    throwDatabaseError("Could not publish announcement", error);
}

export async function deleteAnnouncement(announcementId) {
    const { data, error } = await getSupabaseClient()
        .from("announcements")
        .delete()
        .eq("id", announcementId)
        .select("id")
        .maybeSingle();

    throwDatabaseError("Could not remove announcement", error);
    if (!data) {
        throw new Error("You are not allowed to remove this announcement, or it no longer exists.");
    }
}

export function subscribeToAnnouncements(onChange, onError) {
    return getSupabaseClient()
        .channel("announcements")
        .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "announcements" },
            onChange
        )
        .subscribe((status, error) => reportRealtimeStatus(status, error, onError));
}

export function removeAnnouncementsSubscription(channel) {
    return getSupabaseClient().removeChannel(channel);
}

function throwDatabaseError(action, error) {
    if (error) {
        throw new Error(`${action}: ${error.message}`);
    }
}

export async function getElectionCandidates(includeInactive = false) {
    const pageSize = 500;
    const candidates = [];
    for (let offset = 0; ; offset += pageSize) {
        let query = getSupabaseClient()
            .from("election_candidates")
            .select("id, name, position, party, platform, active")
            .order("position", { ascending: true })
            .order("name", { ascending: true })
            .order("id", { ascending: true });
        if (!includeInactive) {
            query = query.eq("active", true);
        }
        const { data, error } = await query.range(offset, offset + pageSize - 1);
        throwDatabaseError("Could not load election candidates", error);
        candidates.push(...data);
        if (data.length < pageSize) {
            break;
        }
    }
    return candidates;
}

export async function seedElectionCandidates(candidates) {
    if (!candidates.length) {
        return;
    }
    const { error } = await getSupabaseClient()
        .from("election_candidates")
        .insert(candidates);
    throwDatabaseError("Could not migrate election candidates", error);
}

export async function insertElectionCandidate(candidate) {
    const { data, error } = await getSupabaseClient()
        .from("election_candidates")
        .insert(candidate)
        .select("id, name, position, party, platform")
        .single();
    throwDatabaseError("Could not add election candidate", error);
    return data;
}

export async function deleteElectionCandidate(candidateId) {
    const { error } = await getSupabaseClient()
        .from("election_candidates")
        .update({ active: false })
        .eq("id", candidateId);
    throwDatabaseError("Could not remove election candidate", error);
}

export async function getElectionPublicKey() {
    const { data, error } = await getSupabaseClient()
        .from("election_crypto_config")
        .select("id, public_key")
        .eq("id", "current")
        .maybeSingle();
    throwDatabaseError("Could not load the election encryption key", error);
    return data;
}

export async function installElectionPublicKey(publicKey) {
    const { error } = await getSupabaseClient()
        .from("election_crypto_config")
        .insert({ id: "current", public_key: publicKey });
    throwDatabaseError("Could not publish the election public key", error);
}

export async function getEncryptedBallots() {
    const pageSize = 500;
    const ballots = [];
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await getSupabaseClient()
            .from("encrypted_ballots")
            .select("id, key_id, algorithm, iv, wrapped_key, ciphertext")
            .order("id", { ascending: true })
            .range(offset, offset + pageSize - 1);
        throwDatabaseError("Could not load encrypted ballots", error);
        ballots.push(...data);
        if (data.length < pageSize) {
            break;
        }
    }
    return ballots.map((ballot) => ({
        id: ballot.id,
        keyId: ballot.key_id,
        algorithm: ballot.algorithm,
        iv: ballot.iv,
        wrappedKey: ballot.wrapped_key,
        ciphertext: ballot.ciphertext
    }));
}

export async function sendEncryptedBallot(ballot) {
    const { error } = await getSupabaseClient().rpc("submit_encrypted_ballot", {
        p_key_id: "current",
        p_algorithm: ballot.algorithm,
        p_iv: ballot.iv,
        p_wrapped_key: ballot.wrappedKey,
        p_ciphertext: ballot.ciphertext
    });
    throwDatabaseError("Could not submit the encrypted ballot", error);
}

export async function hasSubmittedBallot(userId) {
    const { data, error } = await getSupabaseClient()
        .from("submitted_voters")
        .select("user_id")
        .eq("user_id", userId)
        .maybeSingle();
    throwDatabaseError("Could not check whether this account has voted", error);
    return Boolean(data);
}

export async function getSubmittedVoterIds() {
    const pageSize = 500;
    const voters = [];
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await getSupabaseClient()
            .from("submitted_voters")
            .select("user_id")
            .order("user_id", { ascending: true })
            .range(offset, offset + pageSize - 1);
        throwDatabaseError("Could not load voter participation status", error);
        voters.push(...data.map((row) => row.user_id));
        if (data.length < pageSize) {
            break;
        }
    }
    return voters;
}

export async function getElectionBallotCount() {
    const { data: count, error } = await getSupabaseClient()
        .rpc("get_election_ballot_count");
    throwDatabaseError("Could not load the ballot count", error);
    return count || 0;
}

export async function getElectionVotingState() {
    const control = await getSupabaseClient()
        .from("election_control")
        .select("election_id, election_name, started_at, voting_started_at, voting_open, closed_at")
        .eq("id", "current")
        .single();
    throwDatabaseError("Could not load the election voting status", control.error);
    const finalAnnouncement = await getSupabaseClient()
        .from("announcements")
        .select("id")
        .eq("is_final_result", true)
        .eq("election_id", control.data.election_id)
        .maybeSingle();
    throwDatabaseError(
        "Could not check whether final results were announced",
        finalAnnouncement.error
    );
    return {
        electionId: control.data.election_id,
        electionName: control.data.election_name,
        startedAt: control.data.started_at,
        votingStartedAt: control.data.voting_started_at,
        votingOpen: control.data.voting_open,
        closedAt: control.data.closed_at,
        finalAnnouncementPublished: Boolean(finalAnnouncement.data)
    };
}

export async function closeElectionVoting() {
    const { error } = await getSupabaseClient().rpc("close_election_voting");
    throwDatabaseError("Could not close election voting", error);
}

export async function startElectionVoting() {
    const { error } = await getSupabaseClient().rpc("start_election_voting");
    throwDatabaseError("Could not start election voting", error);
}

export async function startNextElection(electionName, publicKey) {
    const { data, error } = await getSupabaseClient().rpc("start_next_election", {
        p_election_name: electionName,
        p_public_key: publicKey
    });
    throwDatabaseError("Could not prepare the next election", error);
    return data;
}

export async function publishFinalElectionAnnouncement(body) {
    const { data, error } = await getSupabaseClient().rpc(
        "publish_final_election_announcement",
        { p_body: body }
    );
    throwDatabaseError("Could not publish the final results announcement", error);
    return data;
}

export async function getElectionArchives({ includeSnapshot = false } = {}) {
    const columns = includeSnapshot
        ? "id, election_id, election_name, started_at, voting_started_at, closed_at, ballot_count, candidates, results, final_announcement, snapshot, archived_at"
        : "id, election_id, election_name, started_at, voting_started_at, closed_at, ballot_count, candidates, results, final_announcement, archived_at";
    const pageSize = includeSnapshot ? 10 : 500;
    const data = [];
    for (let offset = 0; ; offset += pageSize) {
        const { data: page, error } = await getSupabaseClient()
            .from("election_archives")
            .select(columns)
            .order("archived_at", { ascending: false })
            .order("id", { ascending: true })
            .range(offset, offset + pageSize - 1);
        throwDatabaseError("Could not load archived elections", error);
        data.push(...page);
        if (page.length < pageSize) {
            break;
        }
    }
    return data.map((archive) => ({
        id: archive.id,
        electionId: archive.election_id,
        electionName: archive.election_name,
        startedAt: archive.started_at,
        votingStartedAt: archive.voting_started_at,
        closedAt: archive.closed_at,
        ballotCount: archive.ballot_count,
        candidates: archive.candidates,
        results: archive.results,
        finalAnnouncement: archive.final_announcement,
        snapshot: archive.snapshot,
        archivedAt: archive.archived_at
    }));
}

export async function getPublishedElectionResults() {
    const { data, error } = await getSupabaseClient()
        .from("election_results")
        .select("ballot_count, counts, published_at")
        .eq("id", "current")
        .maybeSingle();
    throwDatabaseError("Could not load published election results", error);
    return data || { ballot_count: 0, counts: {}, published_at: null };
}

export async function publishElectionResults(ballotCount, counts) {
    const { data: userData, error: userError } = await getSupabaseClient().auth.getUser();
    throwDatabaseError("Could not verify the administrator publishing results", userError);
    if (!userData.user) {
        throw new Error("Could not verify the administrator publishing results: no active user.");
    }
    const { error } = await getSupabaseClient()
        .from("election_results")
        .upsert(
            {
                id: "current",
                ballot_count: ballotCount,
                counts,
                published_at: new Date().toISOString(),
                published_by: userData.user.id
            },
            { onConflict: "id" }
        );
    throwDatabaseError("Could not publish the election results", error);
}

function reportRealtimeStatus(status, error, onError, onSubscribed) {
    if (status === "SUBSCRIBED") {
        onSubscribed?.();
    }
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        onError(new Error(error?.message || `Supabase Realtime status: ${status}`));
    }
}

export function subscribeToPublishedElectionResults(onChange, onError, onSubscribed) {
    return getSupabaseClient()
        .channel("published-election-results")
        .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "election_results" },
            onChange
        )
        .subscribe((status, error) => reportRealtimeStatus(status, error, onError, onSubscribed));
}

export function subscribeToElectionVotingChanges(onChange, onError) {
    return getSupabaseClient()
        .channel("election-voting-control")
        .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "election_control" },
            onChange
        )
        .subscribe((status, error) => reportRealtimeStatus(status, error, onError));
}

export function subscribeToElectionTallyChanges(onChange, onError, onSubscribed) {
    return getSupabaseClient()
        .channel("election-tally-inputs")
        .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "encrypted_ballots" },
            onChange
        )
        .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "election_candidates" },
            onChange
        )
        .subscribe((status, error) => reportRealtimeStatus(status, error, onError, onSubscribed));
}

export async function removeElectionRealtimeSubscription(channel) {
    return getSupabaseClient().removeChannel(channel);
}

export async function resetSupabaseElectionVotes() {
    const { error } = await getSupabaseClient().rpc("reset_election_ballots");
    throwDatabaseError("Could not reset election ballots", error);
}

export async function restoreElectionSnapshot(snapshot) {
    const { error } = await getSupabaseClient().rpc("restore_election_snapshot", {
        p_candidates: snapshot.candidates,
        p_ballots: snapshot.ballots,
        p_voters: snapshot.submittedVoters,
        p_results: snapshot.results,
        p_public_key: snapshot.publicKey
    });
    throwDatabaseError("Could not restore the shared election database", error);
}

export async function restoreElectionApplicationSnapshot(snapshot) {
    const args = {
        p_profiles: snapshot.profiles.map((profile) => ({
            id: profile.id,
            login_id: profile.loginId,
            student_id: profile.studentDatabaseId,
            account_type: profile.accountType,
            full_name: profile.fullName,
            role: profile.role,
            status: profile.status,
            created_at: profile.createdAt
        })),
        p_candidates: snapshot.candidates,
        p_ballots: snapshot.ballots,
        p_voters: snapshot.submittedVoters,
        p_results: snapshot.results,
        p_public_key: snapshot.publicKey,
        p_alerts: snapshot.alerts.map((alert) => ({
            id: alert.id,
            created_at: alert.timestamp,
            type: alert.type,
            severity: alert.severity,
            target: alert.target,
            message: alert.message,
            dismissed: alert.dismissed,
            dismissed_at: alert.dismissedAt,
            dismissed_by: alert.dismissedBy,
            created_by: alert.createdBy
        })),
        p_announcements: snapshot.announcements.map((announcement) => ({
            id: announcement.id,
            title: announcement.title,
            body: announcement.body,
            created_at: announcement.createdAt,
            created_by: announcement.createdBy,
            is_final_result: announcement.isFinalResult,
            election_id: announcement.electionId
        }))
    };
    const hasArchiveState = Array.isArray(snapshot.archives) && snapshot.electionState;
    if (hasArchiveState) {
        args.p_archives = snapshot.archives.map((archive) => ({
            id: archive.id,
            election_id: archive.electionId,
            election_name: archive.electionName,
            started_at: archive.startedAt,
            voting_started_at: archive.votingStartedAt,
            closed_at: archive.closedAt,
            ballot_count: archive.ballotCount,
            candidates: archive.candidates,
            results: archive.results,
            final_announcement: archive.finalAnnouncement,
            snapshot: archive.snapshot,
            archived_at: archive.archivedAt
        }));
        args.p_election_state = snapshot.electionState;
    }

    const functionName = hasArchiveState
        ? "restore_election_application_snapshot_v2"
        : "restore_election_application_snapshot";
    const { error } = await getSupabaseClient().rpc(functionName, args);
    throwDatabaseError("Could not restore the complete application backup", error);
}
