ZŁOTE EMROSY 2026 — KOMPLETNY STARTER
====================================

CO JEST W PACZCE
- index.html, styles.css, app.js — responsywna strona gali i panel głosowania
- assets/hero-emrosy.png — grafika hero
- supabase/migrations/001_init.sql — tabele, RLS, kategorie startowe
- supabase/functions/verify-vip — serwerowa weryfikacja roli VIP na Discordzie
- supabase/functions/submit-vote — walidacja i zapis głosów + opcjonalny webhook Sheets
- google-apps-script/Code.gs — odbiór i zapis głosów do Google Sheets

WAŻNE
To kompletny starter do wdrożenia, ale nie może zalogować się do Twojego Discorda,
Supabase ani Google bez utworzenia przez Ciebie aplikacji i wprowadzenia własnych sekretów.
Nie wpisuj tokenów Discord Bot ani Supabase service_role do app.js / HTML.

1. SUPABASE — UTWORZENIE BAZY
1) Wejdź na https://supabase.com/ i utwórz nowy projekt.
2) Otwórz SQL Editor i uruchom cały plik supabase/migrations/001_init.sql.
3) W Project Settings -> API skopiuj Project URL oraz anon/public key.
4) W app.js podmień:
   SUPABASE_URL = 'UZUPELNIJ_SUPABASE_URL'
   SUPABASE_ANON_KEY = 'UZUPELNIJ_SUPABASE_ANON_KEY'
   Klucz anon/public jest przeznaczony do klienta; service_role nigdy nie trafia do przeglądarki.

2. DISCORD OAUTH
1) Wejdź na https://discord.com/developers/applications i utwórz aplikację.
2) W OAuth2 skopiuj Client ID i Client Secret.
3) W Supabase -> Authentication -> Providers -> Discord włącz provider i wklej Client ID + Client Secret.
4) W Discord Developer Portal -> OAuth2 -> Redirects dodaj callback Supabase:
   https://TWÓJ-PROJECT-REF.supabase.co/auth/v1/callback
5) W Supabase -> Authentication -> URL Configuration ustaw Site URL na adres hostowanej strony
   i dodaj ten adres do Redirect URLs, np. https://twoja-domena.pl/**
6) Zakres identify jest wystarczający do logowania. Nie prosimy o hasło Discord.

3. WERYFIKACJA VIP — BOT DISCORD
1) W Discord Developer Portal utwórz bota w tej samej aplikacji (Bot -> Add Bot).
2) Włącz Server Members Intent (Privileged Gateway Intents), jeśli panel go udostępnia.
3) Dodaj bota na serwer, na którym istnieje rola VIP. Bot musi mieć dostęp do serwera.
4) Skopiuj Bot Token (trzymaj go w sekrecie, nigdy w kodzie strony).
5) Skopiuj Server ID i Role ID VIP. Aby skopiować ID, w Discord włącz Developer Mode,
   następnie kliknij prawym przyciskiem serwer/rolę -> Copy ID.
6) Funkcja verify-vip sprawdza członkostwo i obecność dokładnego Role ID.

4. WDROŻENIE FUNKCJI SUPABASE
Zainstaluj Supabase CLI i zaloguj się, albo użyj Supabase Dashboard -> Edge Functions.
Z katalogu projektu wykonaj:

  supabase link --project-ref TWÓJ_PROJECT_REF
  supabase secrets set DISCORD_BOT_TOKEN=... DISCORD_GUILD_ID=... DISCORD_VIP_ROLE_ID=...
  supabase functions deploy verify-vip
  supabase functions deploy submit-vote

W środowisku Supabase ustawiane są automatycznie SUPABASE_URL, SUPABASE_ANON_KEY
oraz SUPABASE_SERVICE_ROLE_KEY. Jeśli CLI poprosi o nie, ustaw je jako sekrety projektu.
NIE umieszczaj service_role w app.js.

5. GOOGLE SHEETS
1) Utwórz arkusz Google. Skopiuj ID z adresu:
   https://docs.google.com/spreadsheets/d/TO_JEST_ID/edit
2) Otwórz https://script.google.com/ i utwórz projekt Apps Script.
3) Wklej zawartość google-apps-script/Code.gs.
4) Ustaw SPREADSHEET_ID oraz WEBHOOK_SECRET w kodzie. Użyj długiego, losowego sekretu.
5) Deploy -> New deployment -> Web app; Execute as: Me; Who has access: Anyone.
6) Skopiuj URL wdrożenia kończący się na /exec.
7) W Supabase ustaw sekrety:
   GOOGLE_SHEETS_WEBHOOK_URL=https://script.google.com/macros/s/.../exec
   GOOGLE_SHEETS_WEBHOOK_SECRET=TEN_SAM_SEKRET
Arkusz będzie otrzymywał wiersze po każdym zapisaniu głosów. Supabase pozostaje źródłem prawdy;
arkusz jest kopią/raportem. Przy późniejszej zmianie głosów w arkuszu zobaczysz kolejne wiersze
z nowszą datą — do raportu końcowego należy brać najnowszy głos użytkownika w danej kategorii.

6. PIERWSZY ADMIN
1) Zaloguj się na stronie przez Discord i przejdź weryfikację VIP.
2) Odczytaj swój Discord ID z profilu lub listy profili w Supabase.
3) W Supabase SQL Editor wykonaj:
   update public.profiles set is_admin = true where discord_id = 'TWOJ_DISCORD_ID';
4) Odśwież stronę. Pojawi się panel administratora.

7. HOSTING
Wrzuć cały folder (index.html, styles.css, app.js, assets/) na Netlify, Cloudflare Pages,
Vercel albo inny hosting statyczny. Nie wrzucaj folderu supabase jako publicznej części strony.
W app.js muszą być wpisane wyłącznie Supabase URL i anon/public key.

JAK DZIAŁA GŁOSOWANIE
- Tylko zalogowani użytkownicy z potwierdzoną rolą VIP mogą głosować.
- Rola jest sprawdzana przez Edge Function po stronie serwera.
- Jedna pozycja w tabeli votes na użytkownika i kategorię (unikalny indeks).
- Zapis głosów przechodzi przez submit-vote; bezpośredni zapis z przeglądarki jest zablokowany RLS.
- Admin może otwierać/zamykać głosowanie i dodawać kategorie/nominowanych.
- Głosy nie są publicznie odczytywalne. Admin ma dostęp do pełnych danych.

PRZED STARTEM OFICJALNEGO GŁOSOWANIA
- Przetestuj logowanie kontem VIP i kontem bez VIP.
- Sprawdź konto spoza serwera oraz rolę VIP odebraną po wcześniejszej weryfikacji.
  Przed każdym głosowaniem warto ponownie wywołać verify-vip; obecna aplikacja robi to przy logowaniu.
- Uzupełnij nominowanych i sprawdź każdą kategorię.
- Zrób testowe głosy i sprawdź zapis w Supabase oraz Google Sheets.
- Ustaw status głosowania na otwarty dopiero po zakończeniu testów.

OGRANICZENIA TEJ WERSJI
To działający fundament platformy. Panel administracyjny obecnie dodaje kategorie i nominowanych
oraz otwiera/zamyka głosowanie; edycję/usuwanie, import nominowanych z CSV, ekran prezentacji
zwycięzców i automatyczne raporty zbiorcze można dobudować w kolejnej iteracji.
