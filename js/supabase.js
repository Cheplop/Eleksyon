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
