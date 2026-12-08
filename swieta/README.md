# Rodzinne Losowanie Świąteczne (Secret Santa)

Prosta, responsywna (mobile-first) aplikacja webowa hostowana statycznie na **GitHub Pages** i połączona z darmową bazą **Supabase**.

## Struktura projektu

- `index.html`, `style.css`, `app.js` – czysty frontend z klientem `@supabase/supabase-js@2` z CDN.
- `config.js` – miejsce na `SUPABASE_URL` oraz `SUPABASE_ANON_KEY`.
- `supabase/schema.sql` – schemat tabel (`participants`, `gift_ideas`), RLS i bezpieczne funkcje RPC.
- `scripts/generate-draw.mjs` – pomocniczy skrypt Node.js do wygenerowania losowania bez powtórzeń, unikalnych PIN-ów oraz zapytania `INSERT`.

## Checklista wdrożenia krok po kroku

### 1. Konfiguracja bazy Supabase
1. Utwórz nowy projekt w [Supabase](https://supabase.com/).
2. Wejdź w **SQL Editor** -> **New query**, wklej całą zawartość pliku `supabase/schema.sql` i kliknij **Run**.
3. Przejdź do **Project Settings** -> **Data API / API Keys** (lub kliknij przycisk **Connect** na górze strony):
   - skopiuj **Project URL** (`https://xxxx.supabase.co`),
   - skopiuj klucz publiczny **anon** / **publishable** (nie używaj klucza `service_role`!).
4. Upewnij się w **Authentication** -> **Settings** / **Data API**, że API dla schematu `public` jest włączone (domyślnie jest włączone).

### 2. Wygenerowanie losowania i PIN-ów
1. Otwórz `scripts/generate-draw.mjs` i wpisz członków rodziny w `PARTICIPANTS` oraz ewentualne wykluczenia w `EXCLUDED_PAIRS` / `EXCLUDED_DIRECTED`.
2. Ustaw docelowy adres `APP_URL` (np. `https://twoj-login.github.io/LosowanieSwiateczne/`).
3. Uruchom lokalnie:
   ```bash
   node scripts/generate-draw.mjs
   ```
4. Skopiuj wygenerowany blok `BEGIN; INSERT INTO public.participants ...; COMMIT;` i uruchom go w **Supabase SQL Editor**.
5. Zachowaj wygenerowane PIN-y / linki wyłącznie prywatnie i roześlij każdemu tylko jego własny link (nie commituj wyników losowania na GitHub!).

### 3. Konfiguracja frontendu i publikacja na GitHub Pages
1. Otwórz `config.js` i wpisz swoje `SUPABASE_URL` oraz `SUPABASE_ANON_KEY`.
2. Wypchnij pliki (`index.html`, `style.css`, `app.js`, `config.js`, itd.) do repozytorium na GitHubie.
3. W repozytorium GitHub przejdź do **Settings** -> **Pages**:
   - w sekcji **Build and deployment** wybierz **Deploy from a branch**,
   - wskaż gałąź `main` oraz folder `/ (root)` i kliknij **Save**.
4. Po 1–2 minutach strona będzie dostępna pod adresem GitHub Pages.
