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
    return json({ message: "Method not allowed." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");

    if (!authHeader) {
      return json({ message: "Brak autoryzacji." }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return json({ message: "Nieprawidłowa sesja." }, 401);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
    });

    // Sprawdzenie profilu i dostępu VIP
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, discord_id, username, vip_verified")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return json({ message: "Nie znaleziono profilu użytkownika." }, 403);
    }

    if (!profile.vip_verified) {
      return json({ message: "Głosowanie dostępne tylko dla VIP." }, 403);
    }

    // Sprawdzenie, czy głosowanie jest otwarte
    const { data: setting, error: settingError } = await admin
      .from("app_settings")
      .select("value")
      .eq("key", "voting_open")
      .maybeSingle();

    if (settingError) throw settingError;

    if (setting?.value !== true) {
      return json({ message: "Głosowanie jest zamknięte." }, 403);
    }

    const body = await req.json();
    const votes = body.votes;

    if (!Array.isArray(votes) || votes.length === 0) {
      return json({ message: "Nie przesłano głosów." }, 400);
    }

    // Pobranie aktywnych kategorii
    const { data: categories, error: categoriesError } = await admin
      .from("categories")
      .select("id, name")
      .eq("is_active", true);

    if (categoriesError) throw categoriesError;

    if (!categories || categories.length === 0) {
      return json({ message: "Brak aktywnych kategorii." }, 400);
    }

    // Wymagany jeden głos w każdej aktywnej kategorii
    if (votes.length !== categories.length) {
      return json({
        message: "Musisz zagłosować we wszystkich aktywnych kategoriach.",
      }, 400);
    }

    const categoryIds = votes.map((vote) => vote.category_id);

    if (
      categoryIds.some((id) => typeof id !== "string") ||
      new Set(categoryIds).size !== categoryIds.length
    ) {
      return json({
        message: "Nieprawidłowe lub powtórzone kategorie.",
      }, 400);
    }

    const activeCategoryIds = new Set(categories.map((c) => c.id));

    if (categoryIds.some((id) => !activeCategoryIds.has(id))) {
      return json({ message: "Nieprawidłowa kategoria." }, 400);
    }

    // Sprawdzenie nominowanych
    const nomineeIds = votes.map((vote) => vote.nominee_id);

    if (nomineeIds.some((id) => typeof id !== "string")) {
      return json({ message: "Nieprawidłowy nominowany." }, 400);
    }

    const { data: nominees, error: nomineesError } = await admin
      .from("nominees")
      .select("id, category_id, display_name")
      .in("id", nomineeIds)
      .eq("is_active", true);

    if (nomineesError) throw nomineesError;

    const nomineeMap = new Map(
      (nominees ?? []).map((nominee) => [nominee.id, nominee]),
    );

    const categoryMap = new Map(
      categories.map((category) => [category.id, category]),
    );

    for (const vote of votes) {
      const nominee = nomineeMap.get(vote.nominee_id);

      if (!nominee || nominee.category_id !== vote.category_id) {
        return json({
          message: "Wybrany nominowany nie należy do wskazanej kategorii.",
        }, 400);
      }
    }

    // Przygotowanie wszystkich głosów do jednego zapisu
    const rows = votes.map((vote) => ({
      user_id: user.id,
      category_id: vote.category_id,
      nominee_id: vote.nominee_id,
    }));

    const { error: insertError } = await admin
      .from("votes")
      .insert(rows);

    if (insertError) {
      if (insertError.code === "23505") {
        return json({
          message: "Twoje głosy zostały już zapisane. Nie można głosować ponownie.",
        }, 409);
      }

      throw insertError;
    }

    // Opcjonalna synchronizacja z Google Sheets
    const sheetsUrl = Deno.env.get("GOOGLE_SHEETS_WEBHOOK_URL");
    const sheetsSecret = Deno.env.get("GOOGLE_SHEETS_WEBHOOK_SECRET");

    let sheetsSynced = false;

    if (sheetsUrl && sheetsSecret) {
      const sheetsVotes = votes.map((vote) => {
        const category = categoryMap.get(vote.category_id)!;
        const nominee = nomineeMap.get(vote.nominee_id)!;

        return {
          category_id: vote.category_id,
          category_name: category.name,
          nominee_id: vote.nominee_id,
          nominee_name: nominee.display_name,
        };
      });

      try {
        const sheetsResponse = await fetch(sheetsUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            secret: sheetsSecret,
            user: {
              discord_id: profile.discord_id,
              username: profile.username,
            },
            votes: sheetsVotes,
          }),
        });

        sheetsSynced = sheetsResponse.ok;

        if (!sheetsSynced) {
          console.error(
            "Google Sheets webhook error:",
            sheetsResponse.status,
          );
        }
      } catch (sheetsError) {
        console.error("Google Sheets sync failed:", sheetsError);
      }
    }

    return json({
      success: true,
      message: "Twoje głosy zostały zapisane.",
      count: rows.length,
      sheets_synced: sheetsSynced,
    });
  } catch (error) {
    console.error("submit-vote:", error);

    return json({
      message: error instanceof Error
        ? error.message
        : "Wystąpił błąd serwera.",
    }, 500);
  }
});
