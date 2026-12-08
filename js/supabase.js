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
    const { data, error } = await getSupabaseClient()
        .from("profiles")
        .select("id, login_id, student_id, account_type, full_name, role, status, created_at")
        .order("created_at", { ascending: true });

    if (error) {
        throw new Error(`Could not load Supabase profiles: ${error.message}`);
    }

    return data.map((profile) => ({
        id: profile.id,
        loginId: profile.login_id,
        studentId: profile.student_id || profile.login_id,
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

export async function getIntrusionAlerts() {
    const { data, error } = await getSupabaseClient()
        .from("intrusion_alerts")
        .select("id, created_at, type, severity, target, message, dismissed, dismissed_at, dismissed_by")
        .order("created_at", { ascending: false })
        .limit(100);

    if (error) {
        throw new Error(`Could not load Supabase intrusion alerts: ${error.message}`);
    }

    return data.map((alert) => ({
        id: alert.id,
        timestamp: alert.created_at,
        type: alert.type,
        severity: alert.severity,
        target: alert.target,
        message: alert.message,
        dismissed: alert.dismissed,
        dismissedAt: alert.dismissed_at,
        dismissedBy: alert.dismissed_by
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
