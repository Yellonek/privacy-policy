-- ============================================================================
-- Rodzinne Losowanie Świąteczne (Secret Santa) - Tryb "Ślepy Organizator"
-- ============================================================================
-- W tym schemacie:
--   1. Losowanie par wykonuje się wyłącznie wewnątrz bazy (admin_reset_and_draw),
--      więc organizator NIE widzi przypisań ani PIN-ów uczestników.
--   2. W tabeli `participants` przechowywane są wyłącznie zahashowane PIN-y
--      (bcrypt) oraz identyfikatory UUID (`assigned_to_id`).
--   3. Każdy uczestnik wybiera swoje imię przy pierwszym wejściu i ustawia
--      własny tajny PIN (funkcja `claim_participant_pin`).
--   4. Organizator ma chroniony hasłem panel do:
--      - przeprowadzenia nowego losowania (z wykluczeniami par),
--      - zresetowania bazy pomysłów na prezenty,
--      - zresetowania zapomnianego PIN-u wybranej osoby.
-- ============================================================================

-- Usunięcie poprzednich funkcji (zarówno ze starej, jak i nowej wersji)
DROP FUNCTION IF EXISTS public.get_santa_dashboard(text);
DROP FUNCTION IF EXISTS public.add_gift_idea(text, text, text, text, text);
DROP FUNCTION IF EXISTS public.delete_gift_idea(text, uuid);

DROP FUNCTION IF EXISTS public.get_app_bootstrap();
DROP FUNCTION IF EXISTS public.claim_participant_pin(text, text);
DROP FUNCTION IF EXISTS public.get_santa_dashboard(text, text);
DROP FUNCTION IF EXISTS public.add_gift_idea(text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.delete_gift_idea(text, text, uuid);
DROP FUNCTION IF EXISTS public.admin_setup_password(text);
DROP FUNCTION IF EXISTS public.admin_get_status(text);
DROP FUNCTION IF EXISTS public.admin_reset_and_draw(text, text[], jsonb, boolean, boolean);
DROP FUNCTION IF EXISTS public.admin_clear_gift_ideas(text);
DROP FUNCTION IF EXISTS public.admin_reset_participant_pin(text, text);

DROP TABLE IF EXISTS public.gift_ideas, public.participants, public.app_settings CASCADE;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabela ustawień aplikacji (m.in. hash hasła organizatora, data ostatniego losowania)
CREATE TABLE public.app_settings (
    key text PRIMARY KEY,
    value text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Tabela uczestników (assigned_to_id to UUID, a PIN jest hashowany bcryptem)
CREATE TABLE public.participants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    pin_hash text NULL,
    assigned_to_id uuid NOT NULL UNIQUE
        REFERENCES public.participants(id)
        ON DELETE RESTRICT
        DEFERRABLE INITIALLY DEFERRED,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT participants_name_not_empty CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    CONSTRAINT participants_no_self_draw CHECK (id <> assigned_to_id)
);

-- 3. Tabela pomysłów na prezenty
CREATE TABLE public.gift_ideas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_id uuid NOT NULL
        REFERENCES public.participants(id)
        ON DELETE CASCADE,
    author_id uuid NOT NULL
        REFERENCES public.participants(id)
        ON DELETE CASCADE,
    title text NOT NULL,
    link text NULL,
    note text NULL,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT gift_ideas_title_length CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    CONSTRAINT gift_ideas_link_valid CHECK (
        link IS NULL
        OR (
            char_length(btrim(link)) BETWEEN 1 AND 1000
            AND btrim(link) ~* '^https?://'
        )
    ),
    CONSTRAINT gift_ideas_note_length CHECK (
        note IS NULL
        OR char_length(btrim(note)) <= 1000
    )
);

CREATE INDEX idx_gift_ideas_recipient_created_at
    ON public.gift_ideas (recipient_id, created_at DESC);

CREATE INDEX idx_gift_ideas_author_created_at
    ON public.gift_ideas (author_id, created_at DESC);

-- 4. Row Level Security (RLS) i pełna blokada bezpośredniego dostępu do tabel
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_ideas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.app_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.participants FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.gift_ideas FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 5. Funkcje RPC dla aplikacji
-- UWAGA: `SET search_path = public, extensions` zapewnia dostęp do funkcji
-- `pgcrypto` (crypt, gen_salt, gen_random_bytes) na Supabase.
-- ============================================================================

-- 5a. Dane startowe (lista imion, czy osoba ma już ustawiony PIN, czy ustawiono hasło admina)
CREATE OR REPLACE FUNCTION public.get_app_bootstrap()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_admin_configured boolean;
    v_participants jsonb;
    v_count integer;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.app_settings WHERE key = 'admin_password_hash'
    )
    INTO v_admin_configured;

    SELECT count(*)::integer INTO v_count FROM public.participants;

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'name', p.name,
                'has_pin', (p.pin_hash IS NOT NULL)
            )
            ORDER BY p.name COLLATE "C"
        ),
        '[]'::jsonb
    )
    INTO v_participants
    FROM public.participants p;

    RETURN jsonb_build_object(
        'admin_configured', v_admin_configured,
        'has_draw', (v_count >= 2),
        'participants', v_participants
    );
END;
$$;

-- 5b. Pobranie danych dashboardu po zweryfikowaniu (name, pin)
CREATE OR REPLACE FUNCTION public.get_santa_dashboard(
    p_name text,
    p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_name text := btrim(coalesce(p_name, ''));
    v_pin text := upper(btrim(coalesce(p_pin, '')));
    v_participant public.participants%ROWTYPE;
    v_assigned_name text;
    v_family_members jsonb;
    v_ideas_for_assigned jsonb;
    v_my_ideas jsonb;
BEGIN
    IF char_length(v_name) = 0 OR char_length(v_pin) < 4 THEN
        RETURN NULL;
    END IF;

    SELECT *
    INTO v_participant
    FROM public.participants p
    WHERE p.name = v_name
    LIMIT 1;

    IF NOT FOUND OR v_participant.pin_hash IS NULL THEN
        RETURN NULL;
    END IF;

    IF v_participant.pin_hash <> crypt(v_pin, v_participant.pin_hash) THEN
        RETURN NULL;
    END IF;

    SELECT p.name
    INTO v_assigned_name
    FROM public.participants p
    WHERE p.id = v_participant.assigned_to_id;

    SELECT coalesce(jsonb_agg(p.name ORDER BY p.name COLLATE "C"), '[]'::jsonb)
    INTO v_family_members
    FROM public.participants p;

    -- Pomysły dla wylosowanej osoby (BEZ pola author i BEZ id)
    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'title', g.title,
                'link', g.link,
                'note', g.note,
                'created_at', g.created_at
            )
            ORDER BY g.created_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_ideas_for_assigned
    FROM public.gift_ideas g
    WHERE g.recipient_id = v_participant.assigned_to_id;

    -- Pomysły zgłoszone przez zalogowanego użytkownika
    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', g.id,
                'recipient', r.name,
                'title', g.title,
                'link', g.link,
                'note', g.note,
                'created_at', g.created_at
            )
            ORDER BY g.created_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_my_ideas
    FROM public.gift_ideas g
    JOIN public.participants r ON r.id = g.recipient_id
    WHERE g.author_id = v_participant.id;

    RETURN jsonb_build_object(
        'participant', jsonb_build_object(
            'name', v_participant.name,
            'assigned_to', v_assigned_name
        ),
        'family_members', v_family_members,
        'ideas_for_assigned', v_ideas_for_assigned,
        'my_ideas', v_my_ideas
    );
END;
$$;

-- 5c. Ustawienie własnego PIN-u przy pierwszym logowaniu
CREATE OR REPLACE FUNCTION public.claim_participant_pin(
    p_name text,
    p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_name text := btrim(coalesce(p_name, ''));
    v_pin text := upper(btrim(coalesce(p_pin, '')));
    v_participant public.participants%ROWTYPE;
BEGIN
    IF char_length(v_pin) < 4 OR char_length(v_pin) > 12 THEN
        RAISE EXCEPTION 'INVALID_PIN_FORMAT' USING ERRCODE = 'P0001';
    END IF;

    SELECT *
    INTO v_participant
    FROM public.participants p
    WHERE p.name = v_name
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_PARTICIPANT' USING ERRCODE = 'P0001';
    END IF;

    IF v_participant.pin_hash IS NOT NULL THEN
        RAISE EXCEPTION 'PIN_ALREADY_SET' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.participants
    SET pin_hash = crypt(v_pin, gen_salt('bf'))
    WHERE id = v_participant.id;

    RETURN public.get_santa_dashboard(v_name, v_pin);
END;
$$;

-- 5d. Dodanie pomysłu na prezent
CREATE OR REPLACE FUNCTION public.add_gift_idea(
    p_name text,
    p_pin text,
    p_recipient text,
    p_title text,
    p_link text DEFAULT NULL,
    p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_name text := btrim(coalesce(p_name, ''));
    v_pin text := upper(btrim(coalesce(p_pin, '')));
    v_author public.participants%ROWTYPE;
    v_recipient_name text := btrim(coalesce(p_recipient, ''));
    v_recipient_id uuid;
    v_title text := btrim(coalesce(p_title, ''));
    v_link text := nullif(btrim(coalesce(p_link, '')), '');
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
    v_inserted public.gift_ideas%ROWTYPE;
BEGIN
    SELECT *
    INTO v_author
    FROM public.participants p
    WHERE p.name = v_name
    LIMIT 1;

    IF NOT FOUND
        OR v_author.pin_hash IS NULL
        OR char_length(v_pin) < 4
        OR v_author.pin_hash <> crypt(v_pin, v_author.pin_hash)
    THEN
        RAISE EXCEPTION 'INVALID_PIN' USING ERRCODE = 'P0001';
    END IF;

    SELECT p.id
    INTO v_recipient_id
    FROM public.participants p
    WHERE p.name = v_recipient_name
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_RECIPIENT' USING ERRCODE = 'P0001';
    END IF;

    IF char_length(v_title) = 0 OR char_length(v_title) > 200 THEN
        RAISE EXCEPTION 'INVALID_TITLE' USING ERRCODE = 'P0001';
    END IF;

    IF v_link IS NOT NULL AND (char_length(v_link) > 1000 OR v_link !~* '^https?://') THEN
        RAISE EXCEPTION 'INVALID_LINK' USING ERRCODE = 'P0001';
    END IF;

    IF v_note IS NOT NULL AND char_length(v_note) > 1000 THEN
        RAISE EXCEPTION 'INVALID_NOTE' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.gift_ideas (recipient_id, author_id, title, link, note)
    VALUES (v_recipient_id, v_author.id, v_title, v_link, v_note)
    RETURNING * INTO v_inserted;

    RETURN jsonb_build_object(
        'id', v_inserted.id,
        'recipient', v_recipient_name,
        'title', v_inserted.title,
        'link', v_inserted.link,
        'note', v_inserted.note,
        'created_at', v_inserted.created_at
    );
END;
$$;

-- 5e. Usunięcie własnego pomysłu na prezent
CREATE OR REPLACE FUNCTION public.delete_gift_idea(
    p_name text,
    p_pin text,
    p_idea_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_name text := btrim(coalesce(p_name, ''));
    v_pin text := upper(btrim(coalesce(p_pin, '')));
    v_author public.participants%ROWTYPE;
BEGIN
    SELECT *
    INTO v_author
    FROM public.participants p
    WHERE p.name = v_name
    LIMIT 1;

    IF NOT FOUND
        OR v_author.pin_hash IS NULL
        OR char_length(v_pin) < 4
        OR v_author.pin_hash <> crypt(v_pin, v_author.pin_hash)
    THEN
        RAISE EXCEPTION 'INVALID_PIN' USING ERRCODE = 'P0001';
    END IF;

    DELETE FROM public.gift_ideas
    WHERE id = p_idea_id
      AND author_id = v_author.id;

    RETURN FOUND;
END;
$$;

-- ============================================================================
-- 6. Funkcje RPC Panelu Organizatora (bez ujawniania par i PIN-ów!)
-- ============================================================================

-- 6a. Jednorazowe ustawienie hasła organizatora (działa tylko gdy nie jest jeszcze ustawione)
CREATE OR REPLACE FUNCTION public.admin_setup_password(p_new_password text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_password text := coalesce(p_new_password, '');
BEGIN
    IF char_length(v_password) < 6 OR char_length(v_password) > 100 THEN
        RAISE EXCEPTION 'INVALID_ADMIN_PASSWORD_FORMAT' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.app_settings (key, value, updated_at)
    VALUES ('admin_password_hash', crypt(v_password, gen_salt('bf')), now())
    ON CONFLICT (key) DO NOTHING;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ADMIN_ALREADY_CONFIGURED' USING ERRCODE = 'P0001';
    END IF;

    RETURN true;
END;
$$;

-- 6b. Status panelu organizatora (liczba pomysłów, lista imion + czy ustawiły PIN)
CREATE OR REPLACE FUNCTION public.admin_get_status(p_admin_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_hash text;
    v_participants jsonb;
    v_ideas_count integer;
    v_last_draw_at text;
BEGIN
    SELECT value INTO v_hash FROM public.app_settings WHERE key = 'admin_password_hash';
    IF v_hash IS NULL THEN
        RAISE EXCEPTION 'ADMIN_NOT_CONFIGURED' USING ERRCODE = 'P0001';
    END IF;
    IF coalesce(p_admin_password, '') = '' OR v_hash <> crypt(p_admin_password, v_hash) THEN
        RAISE EXCEPTION 'INVALID_ADMIN_PASSWORD' USING ERRCODE = 'P0001';
    END IF;

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'name', p.name,
                'has_pin', (p.pin_hash IS NOT NULL)
            )
            ORDER BY p.name COLLATE "C"
        ),
        '[]'::jsonb
    )
    INTO v_participants
    FROM public.participants p;

    SELECT count(*)::integer INTO v_ideas_count FROM public.gift_ideas;
    SELECT value INTO v_last_draw_at FROM public.app_settings WHERE key = 'last_draw_at';

    RETURN jsonb_build_object(
        'participants', v_participants,
        'ideas_count', v_ideas_count,
        'last_draw_at', v_last_draw_at
    );
END;
$$;

-- 6c. Ślepe losowanie i opcjonalny reset bazy pomysłów / PIN-ów
CREATE OR REPLACE FUNCTION public.admin_reset_and_draw(
    p_admin_password text,
    p_names text[],
    p_exclusions jsonb DEFAULT '[]'::jsonb,
    p_clear_ideas boolean DEFAULT true,
    p_keep_pins boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_hash text;
    v_names text[];
    v_n integer;
    v_distinct_count integer;
    v_forbidden boolean[];
    v_forbidden_count integer[];
    v_order integer[];
    v_cand_pool integer[];
    v_cand_count integer[];
    v_cand_idx integer[];
    v_used boolean[];
    v_assign integer[];
    v_step_receiver integer[];
    v_ids uuid[];
    v_excl jsonb;
    v_a text;
    v_b text;
    v_idx_a integer;
    v_idx_b integer;
    v_i integer;
    v_j integer;
    v_k integer;
    v_tmp integer;
    v_rand_idx integer;
    v_rand_val bigint;
    v_pos integer;
    v_steps integer;
    v_giver integer;
    v_recv integer;
    v_row_cands integer[];
    v_cand_len integer;
    v_found_cand boolean;
    v_saved_pin_hash text;
BEGIN
    SELECT value INTO v_hash FROM public.app_settings WHERE key = 'admin_password_hash';
    IF v_hash IS NULL THEN
        RAISE EXCEPTION 'ADMIN_NOT_CONFIGURED' USING ERRCODE = 'P0001';
    END IF;
    IF coalesce(p_admin_password, '') = '' OR v_hash <> crypt(p_admin_password, v_hash) THEN
        RAISE EXCEPTION 'INVALID_ADMIN_PASSWORD' USING ERRCODE = 'P0001';
    END IF;

    -- Walidacja listy imion
    SELECT array_agg(btrim(n) ORDER BY ord)
    INTO v_names
    FROM unnest(coalesce(p_names, ARRAY[]::text[])) WITH ORDINALITY AS t(n, ord)
    WHERE char_length(btrim(n)) > 0;

    v_n := coalesce(array_length(v_names, 1), 0);
    IF v_n < 2 THEN
        RAISE EXCEPTION 'TOO_FEW_PARTICIPANTS' USING ERRCODE = 'P0001';
    END IF;
    IF v_n > 100 THEN
        RAISE EXCEPTION 'TOO_MANY_PARTICIPANTS' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (SELECT 1 FROM unnest(v_names) AS n WHERE char_length(n) > 80) THEN
        RAISE EXCEPTION 'INVALID_PARTICIPANT_NAME' USING ERRCODE = 'P0001';
    END IF;

    SELECT count(DISTINCT lower(n))::integer
    INTO v_distinct_count
    FROM unnest(v_names) AS n;

    IF v_distinct_count <> v_n THEN
        RAISE EXCEPTION 'DUPLICATE_NAMES' USING ERRCODE = 'P0001';
    END IF;

    -- Macierz wykluczeń (rozmiar v_n * v_n, indeksy 1..v_n)
    v_forbidden := array_fill(false, ARRAY[v_n * v_n]);
    v_forbidden_count := array_fill(1, ARRAY[v_n]);

    FOR v_i IN 1..v_n LOOP
        v_forbidden[(v_i - 1) * v_n + v_i] := true;
    END LOOP;

    IF p_exclusions IS NOT NULL AND jsonb_typeof(p_exclusions) <> 'array' THEN
        RAISE EXCEPTION 'INVALID_EXCLUSION' USING ERRCODE = 'P0001';
    END IF;

    FOR v_excl IN SELECT value FROM jsonb_array_elements(coalesce(p_exclusions, '[]'::jsonb)) LOOP
        IF jsonb_typeof(v_excl) <> 'array' OR jsonb_array_length(v_excl) <> 2 THEN
            RAISE EXCEPTION 'INVALID_EXCLUSION' USING ERRCODE = 'P0001';
        END IF;

        v_a := btrim(coalesce(v_excl->>0, ''));
        v_b := btrim(coalesce(v_excl->>1, ''));
        v_idx_a := array_position(v_names, v_a);
        v_idx_b := array_position(v_names, v_b);

        IF v_idx_a IS NULL OR v_idx_b IS NULL OR v_idx_a = v_idx_b THEN
            RAISE EXCEPTION 'INVALID_EXCLUSION' USING ERRCODE = 'P0001';
        END IF;

        IF NOT v_forbidden[(v_idx_a - 1) * v_n + v_idx_b] THEN
            v_forbidden[(v_idx_a - 1) * v_n + v_idx_b] := true;
            v_forbidden_count[v_idx_a] := v_forbidden_count[v_idx_a] + 1;
        END IF;
        IF NOT v_forbidden[(v_idx_b - 1) * v_n + v_idx_a] THEN
            v_forbidden[(v_idx_b - 1) * v_n + v_idx_a] := true;
            v_forbidden_count[v_idx_b] := v_forbidden_count[v_idx_b] + 1;
        END IF;
    END LOOP;

    -- Losowa kolejność osób + sortowanie MRV (najbardziej ograniczone osoby na początku)
    v_order := ARRAY(SELECT generate_series(1, v_n));
    FOR v_i IN REVERSE v_n..2 LOOP
        v_rand_val := ('x' || '00000000' || encode(gen_random_bytes(4), 'hex'))::bit(64)::bigint;
        v_rand_idx := (v_rand_val % v_i)::integer + 1;
        v_tmp := v_order[v_i];
        v_order[v_i] := v_order[v_rand_idx];
        v_order[v_rand_idx] := v_tmp;
    END LOOP;

    FOR v_i IN 2..v_n LOOP
        v_tmp := v_order[v_i];
        v_j := v_i - 1;
        WHILE v_j >= 1 AND v_forbidden_count[v_order[v_j]] < v_forbidden_count[v_tmp] LOOP
            v_order[v_j + 1] := v_order[v_j];
            v_j := v_j - 1;
        END LOOP;
        v_order[v_j + 1] := v_tmp;
    END LOOP;

    -- Przetasowane listy kandydatów dla każdego kroku
    v_cand_pool := array_fill(0, ARRAY[v_n * v_n]);
    v_cand_count := array_fill(0, ARRAY[v_n]);

    FOR v_pos IN 1..v_n LOOP
        v_giver := v_order[v_pos];
        v_row_cands := ARRAY[]::integer[];

        FOR v_j IN 1..v_n LOOP
            IF NOT v_forbidden[(v_giver - 1) * v_n + v_j] THEN
                v_row_cands := array_append(v_row_cands, v_j);
            END IF;
        END LOOP;

        v_cand_len := coalesce(array_length(v_row_cands, 1), 0);
        IF v_cand_len = 0 THEN
            RAISE EXCEPTION 'DRAW_IMPOSSIBLE' USING ERRCODE = 'P0001';
        END IF;

        FOR v_i IN REVERSE v_cand_len..2 LOOP
            v_rand_val := ('x' || '00000000' || encode(gen_random_bytes(4), 'hex'))::bit(64)::bigint;
            v_rand_idx := (v_rand_val % v_i)::integer + 1;
            v_tmp := v_row_cands[v_i];
            v_row_cands[v_i] := v_row_cands[v_rand_idx];
            v_row_cands[v_rand_idx] := v_tmp;
        END LOOP;

        v_cand_count[v_pos] := v_cand_len;
        FOR v_k IN 1..v_cand_len LOOP
            v_cand_pool[(v_pos - 1) * v_n + v_k] := v_row_cands[v_k];
        END LOOP;
    END LOOP;

    -- Iteracyjny backtracking
    v_cand_idx := array_fill(0, ARRAY[v_n]);
    v_used := array_fill(false, ARRAY[v_n]);
    v_assign := array_fill(0, ARRAY[v_n]);
    v_step_receiver := array_fill(0, ARRAY[v_n]);
    v_pos := 1;
    v_steps := 0;

    WHILE v_pos >= 1 AND v_pos <= v_n LOOP
        v_steps := v_steps + 1;
        IF v_steps > 50000 THEN
            RAISE EXCEPTION 'DRAW_IMPOSSIBLE' USING ERRCODE = 'P0001';
        END IF;

        IF v_step_receiver[v_pos] <> 0 THEN
            v_used[v_step_receiver[v_pos]] := false;
            v_assign[v_order[v_pos]] := 0;
            v_step_receiver[v_pos] := 0;
        END IF;

        v_found_cand := false;
        v_k := v_cand_idx[v_pos] + 1;
        WHILE v_k <= v_cand_count[v_pos] LOOP
            v_recv := v_cand_pool[(v_pos - 1) * v_n + v_k];
            IF NOT v_used[v_recv] THEN
                v_cand_idx[v_pos] := v_k;
                v_used[v_recv] := true;
                v_assign[v_order[v_pos]] := v_recv;
                v_step_receiver[v_pos] := v_recv;
                v_found_cand := true;
                EXIT;
            END IF;
            v_k := v_k + 1;
        END LOOP;

        IF v_found_cand THEN
            v_pos := v_pos + 1;
        ELSE
            v_cand_idx[v_pos] := 0;
            v_pos := v_pos - 1;
        END IF;
    END LOOP;

    IF v_pos = 0 THEN
        RAISE EXCEPTION 'DRAW_IMPOSSIBLE' USING ERRCODE = 'P0001';
    END IF;

    -- Opcjonalne zachowanie dotychczasowych PIN-ów i/lub pomysłów na czas podmiany tabeli
    IF p_keep_pins THEN
        CREATE TEMP TABLE IF NOT EXISTS pg_temp.tmp_saved_pins (
            name text PRIMARY KEY,
            pin_hash text
        ) ON COMMIT DROP;
        TRUNCATE pg_temp.tmp_saved_pins;
        INSERT INTO pg_temp.tmp_saved_pins (name, pin_hash)
        SELECT p.name, p.pin_hash
        FROM public.participants p
        WHERE p.pin_hash IS NOT NULL;
    END IF;

    IF NOT p_clear_ideas THEN
        CREATE TEMP TABLE IF NOT EXISTS pg_temp.tmp_saved_ideas (
            recipient_name text,
            author_name text,
            title text,
            link text,
            note text,
            created_at timestamptz
        ) ON COMMIT DROP;
        TRUNCATE pg_temp.tmp_saved_ideas;
        INSERT INTO pg_temp.tmp_saved_ideas (recipient_name, author_name, title, link, note, created_at)
        SELECT r.name, a.name, g.title, g.link, g.note, g.created_at
        FROM public.gift_ideas g
        JOIN public.participants r ON r.id = g.recipient_id
        JOIN public.participants a ON a.id = g.author_id;
    END IF;

    DELETE FROM public.gift_ideas;
    DELETE FROM public.participants;

    v_ids := ARRAY(SELECT gen_random_uuid() FROM generate_series(1, v_n));

    FOR v_i IN 1..v_n LOOP
        v_saved_pin_hash := NULL;
        IF p_keep_pins THEN
            SELECT sp.pin_hash INTO v_saved_pin_hash
            FROM pg_temp.tmp_saved_pins sp
            WHERE sp.name = v_names[v_i];
        END IF;

        INSERT INTO public.participants (id, name, pin_hash, assigned_to_id)
        VALUES (v_ids[v_i], v_names[v_i], v_saved_pin_hash, v_ids[v_assign[v_i]]);
    END LOOP;

    IF NOT p_clear_ideas THEN
        INSERT INTO public.gift_ideas (recipient_id, author_id, title, link, note, created_at)
        SELECT r.id, a.id, s.title, s.link, s.note, s.created_at
        FROM pg_temp.tmp_saved_ideas s
        JOIN public.participants r ON r.name = s.recipient_name
        JOIN public.participants a ON a.name = s.author_name;
    END IF;

    INSERT INTO public.app_settings (key, value, updated_at)
    VALUES ('last_draw_at', now()::text, now())
    ON CONFLICT (key) DO UPDATE
    SET value = excluded.value,
        updated_at = now();

    RETURN jsonb_build_object(
        'ok', true,
        'count', v_n,
        'cleared_ideas', p_clear_ideas,
        'kept_pins', p_keep_pins
    );
END;
$$;

-- 6d. Wyzerowanie wyłącznie bazy pomysłów na prezenty
CREATE OR REPLACE FUNCTION public.admin_clear_gift_ideas(p_admin_password text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_hash text;
    v_deleted integer;
BEGIN
    SELECT value INTO v_hash FROM public.app_settings WHERE key = 'admin_password_hash';
    IF v_hash IS NULL THEN
        RAISE EXCEPTION 'ADMIN_NOT_CONFIGURED' USING ERRCODE = 'P0001';
    END IF;
    IF coalesce(p_admin_password, '') = '' OR v_hash <> crypt(p_admin_password, v_hash) THEN
        RAISE EXCEPTION 'INVALID_ADMIN_PASSWORD' USING ERRCODE = 'P0001';
    END IF;

    DELETE FROM public.gift_ideas;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    RETURN v_deleted;
END;
$$;

-- 6e. Zresetowanie zapomnianego PIN-u jednego uczestnika
CREATE OR REPLACE FUNCTION public.admin_reset_participant_pin(
    p_admin_password text,
    p_participant_name text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_hash text;
BEGIN
    SELECT value INTO v_hash FROM public.app_settings WHERE key = 'admin_password_hash';
    IF v_hash IS NULL THEN
        RAISE EXCEPTION 'ADMIN_NOT_CONFIGURED' USING ERRCODE = 'P0001';
    END IF;
    IF coalesce(p_admin_password, '') = '' OR v_hash <> crypt(p_admin_password, v_hash) THEN
        RAISE EXCEPTION 'INVALID_ADMIN_PASSWORD' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.participants
    SET pin_hash = NULL
    WHERE name = btrim(coalesce(p_participant_name, ''));

    RETURN FOUND;
END;
$$;

-- Uprawnienia wywoływania RPC
REVOKE ALL ON FUNCTION public.get_app_bootstrap() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_santa_dashboard(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_participant_pin(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.add_gift_idea(text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_gift_idea(text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_setup_password(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_get_status(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_reset_and_draw(text, text[], jsonb, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_clear_gift_ideas(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_reset_participant_pin(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_app_bootstrap() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_santa_dashboard(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_participant_pin(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_gift_idea(text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_gift_idea(text, text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_setup_password(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_status(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_and_draw(text, text[], jsonb, boolean, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_clear_gift_ideas(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_participant_pin(text, text) TO anon, authenticated;
