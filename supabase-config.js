

"use strict";

const SUPABASE_URL = "https://sehismwjvxaiiuxcgjsz.supabase.co";

const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_3467yHVeeRlfByAAv1_mHQ_V4WDluSZ";

if (!window.supabase || typeof window.supabase.createClient !== "function") {
    throw new Error(
        "Supabase JavaScript library failed to load. Check your internet connection."
    );
}

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    {
        auth: {
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: true
        }
    }
);

console.log("Supabase client initialized successfully.");

async function testSupabaseConnection() {
    try {
        const { data, error } = await supabaseClient
            .from("stores")
            .select("id")
            .limit(1);

        if (error) {
            throw error;
        }

        console.log("Supabase database connection successful.", data);

        return true;

    } catch (error) {
        console.error(
            "Supabase connection failed:",
            error.message
        );

        return false;
    }
}