# Rodzinne Losowanie Świąteczne (Secret Santa) — tryb „Ślepy Organizator”

Prosta, responsywna (mobile-first) aplikacja webowa hostowana statycznie na **GitHub Pages** i połączona z darmową bazą **Supabase**.

Losowanie par odbywa się **bezpośrednio w bazie danych**, a każdy uczestnik przy pierwszym wejściu sam ustawia swój tajny PIN (zapisywany jako hash `bcrypt`). Dzięki temu organizator nie widzi ani przypisań, ani cudzych PIN-ów.

## Pliki aplikacji (do wrzucenia na GitHub Pages)

- `index.html` – interfejs uczestnika oraz chroniony hasłem **Panel organizatora**
- `style.css` – responsywne style mobile-first
- `app.js` – logika logowania, pomysłów na prezenty i panelu organizatora
- `config.js` – konfiguracja `SUPABASE_URL` i `SUPABASE_ANON_KEY`

Plik `supabase/schema.sql` służy do jednorazowego uruchomienia w **Supabase SQL Editor**.

## Jak uruchomić krok po kroku

### 1. Baza danych Supabase
1. Wejdź do swojego projektu w [Supabase](https://supabase.com/) -> **SQL Editor** -> **New query**.
2. Wklej całą zawartość pliku `supabase/schema.sql` i kliknij **Run**.
3. Upewnij się, że w `config.js` wpisane są Twoje `SUPABASE_URL` oraz `SUPABASE_ANON_KEY` (`sb_publishable_...`).

### 2. Publikacja na GitHub Pages
1. Wrzuć pliki `index.html`, `style.css`, `app.js` oraz `config.js` na GitHuba (np. do podfolderu `swieta/` w repozytorium GitHub Pages).
2. Poczekaj 1–2 minuty na wdrożenie strony.

### 3. Pierwsze losowanie (Panel organizatora)
1. Otwórz swoją stronę w przeglądarce i kliknij **Panel organizatora** na dole strony.
2. Ustaw jednorazowe **hasło organizatora** (min. 6 znaków).
3. Wpisz imiona uczestników (jedno w linii) oraz ewentualne wykluczenia par (np. `Anna - Marek`).
4. Kliknij **Wykonaj nowe losowanie**.
5. Wyślij rodzinie **jeden wspólny link** do strony — każda osoba wybierze swoje imię, ustawi własny PIN i zobaczy wylosowaną przez siebie osobę.

### 4. Resetowanie w kolejnych latach lub po testach
W **Panelu organizatora** możesz w każdej chwili:
- uruchomić **nowe losowanie** (z opcjonalnym wyczyszczeniem bazy pomysłów i zresetowaniem lub zachowaniem PIN-ów),
- **wyczyścić samą bazę pomysłów** bez zmiany wylosowanych par,
- **zresetować PIN** konkretnej osobie, jeśli go zapomniała.
