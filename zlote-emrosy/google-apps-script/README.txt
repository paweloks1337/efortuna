ZŁOTE EMROSY 2026 – prototyp

Otwórz index.html w przeglądarce. Zachowaj folder assets obok pliku.
Publikacja: wrzuć index.html i assets do repozytorium GitHub Pages lub hostingu statycznego.

Konfiguracja w index.html, na dole w sekcji script:
- END_DATE: data końca w ISO z przesunięciem strefy, np. 2026-12-31T20:00:00+01:00 (przykład).
- categories: lista kategorii.
- nominees: wpisz np. {'Admin roku':['Nick1','Nick2']}.
- zwiastun: dodaj plik mp4 i element video controls w sekcji #trailer.

To prototyp front-end. Głosy są zapisywane tylko w localStorage na urządzeniu. Brak wspólnej bazy, logowania Discord, zabezpieczenia przed wieloma głosami i rzeczywistych wyników. Do produkcji potrzebny jest backend i OAuth Discord, np. Supabase Auth + baza z unikalnym głosem na użytkownika i kategorię. Termin w tym prototypie jest tylko odliczaniem, nie blokuje głosowania. Czcionki Google Fonts wymagają internetu, bez niego działa Georgia/Arial.
