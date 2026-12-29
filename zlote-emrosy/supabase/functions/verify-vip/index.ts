import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ eligible: false, message: "Method not allowed." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const botToken = Deno.env.get("DISCORD_BOT_TOKEN");
    const guildId = Deno.env.get("DISCORD_GUILD_ID");
    const vipRoleId = Deno.env.get("DISCORD_VIP_ROLE_ID");

    if (!botToken || !guildId || !vipRoleId) {
      throw new Error("Brak konfiguracji Discord w Supabase Secrets.");
    }

    const authHeader = req.headers.get("Authorization");

    if (!authHeader) {
      return json({ eligible: false, message: "Brak autoryzacji." }, 401);
    }

    const supabaseUser = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseUser.auth.getUser();

    if (authError || !user) {
      return json({ eligible: false, message: "Nieprawidłowa sesja." }, 401);
    }

    const discordIdentity = user.identities?.find(
      (identity) => identity.provider === "discord",
    );

    const discordId =
      discordIdentity?.identity_data?.id ??
      user.user_metadata?.provider_id ??
      user.user_metadata?.sub;

    if (!discordId) {
      return json({
        eligible: false,
        message: "Nie udało się odczytać Discord ID.",
      }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
    });

    const discordResponse = await fetch(
      `https://discord.com/api/v10/guilds/${guildId}/members/${discordId}`,
      {
        headers: {
          Authorization: `Bot ${botToken}`,
        },
      },
    );

    let eligible = false;

    if (discordResponse.ok) {
      const member = await discordResponse.json();
      eligible = Array.isArray(member.roles) &&
        member.roles.includes(vipRoleId);
    } else if (discordResponse.status !== 404) {
      const details = await discordResponse.text();
      throw new Error(
        `Discord API error (${discordResponse.status}): ${details}`,
      );
    }

    const username =
      user.user_metadata?.global_name ??
      user.user_metadata?.full_name ??
      user.user_metadata?.name ??
      "Użytkownik Discord";

    const avatarUrl = user.user_metadata?.avatar_url ?? null;

    const { error: profileError } = await admin
      .from("profiles")
      .upsert(
        {
          id: user.id,
          discord_id: String(discordId),
          username,
          avatar_url: avatarUrl,
          vip_verified: eligible,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      );

    if (profileError) throw profileError;

    return json({
      eligible,
      profile: {
        id: user.id,
        discord_id: String(discordId),
        username,
        avatar_url: avatarUrl,
        vip_verified: eligible,
      },
      message: eligible
        ? "Dostęp VIP aktywny."
        : "Nie masz wymaganej roli VIP na serwerze.",
    });
  } catch (error) {
    console.error("verify-vip:", error);
    return json({
      eligible: false,
      message: error instanceof Error ? error.message : "Błąd serwera.",
    }, 500);
  }
});
