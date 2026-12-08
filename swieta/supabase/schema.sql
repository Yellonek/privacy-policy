-- ============================================================================
-- Rodzinne Losowanie Świąteczne (Secret Santa) - Schemat bazy danych Supabase
-- ============================================================================
-- Ten skrypt tworzy tabele `participants` i `gift_ideas`, włącza Row Level
-- Security (RLS), blokuje bezpośredni dostęp przez API tabel dla klucza `anon`
-- oraz udostępnia bezpieczne funkcje RPC (`SECURITY DEFINER`).
--
-- Dzięki temu osoba znająca tylko swój PIN nie może podejrzeć tabeli uczestników,
-- par innych osób ani autorów pomysłów dla wylosowanej przez siebie osoby.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabela uczestników
CREATE TABLE IF NOT EXISTS public.participants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    pin text NOT NULL UNIQUE,
    assigned_to text NOT NULL UNIQUE
        REFERENCES public.participants(name)
        ON UPDATE CASCADE
        DEFERRABLE INITIALLY DEFERRED,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT participants_name_not_empty CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    CONSTRAINT participants_pin_normalized CHECK (
        pin = upper(btrim(pin))
        AND char_length(pin) BETWEEN 4 AND 12
    ),
    CONSTRAINT participants_no_self_draw CHECK (name <> assigned_to)
);

-- 2. Tabela pomysłów na prezenty
CREATE TABLE IF NOT EXISTS public.gift_ideas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient text NOT NULL
        REFERENCES public.participants(name)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    author text NOT NULL
        REFERENCES public.participants(name)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_gift_ideas_recipient_created_at
    ON public.gift_ideas (recipient, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_gift_ideas_author_created_at
    ON public.gift_ideas (author, created_at DESC);

-- 3. Row Level Security (RLS) i odcięcie bezpośredniego dostępu do tabel
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_ideas ENABLE ROW LEVEL SECURITY;

-- Brak polityk SELECT/INSERT/UPDATE/DELETE dla `anon` i `authenticated` + REVOKE:
-- bezpośrednie zapytania do tabel (np. /rest/v1/participants) nie zwrócą ani nie zmienią żadnych rekordów.
REVOKE ALL ON TABLE public.participants FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.gift_ideas FROM PUBLIC, anon, authenticated;

-- 4. Funkcje RPC dostępne dla aplikacji frontendowej

-- 4a. Pobranie danych dashboardu wyłącznie dla podanego PIN-u
CREATE OR REPLACE FUNCTION public.get_santa_dashboard(p_pin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pin text := upper(btrim(coalesce(p_pin, '')));
    v_participant public.participants%ROWTYPE;
    v_family_members jsonb;
    v_ideas_for_assigned jsonb;
    v_my_ideas jsonb;
BEGIN
    IF char_length(v_pin) < 4 THEN
        RETURN NULL;
    END IF;

    SELECT *
    INTO v_participant
    FROM public.participants
    WHERE pin = v_pin
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    -- Lista imion wszystkich członków rodziny (bez PIN-ów i bez powiązań assigned_to)
    SELECT coalesce(jsonb_agg(p.name ORDER BY p.name COLLATE "C"), '[]'::jsonb)
    INTO v_family_members
    FROM public.participants p;

    -- Pomysły dla osoby wylosowanej przez zalogowanego użytkownika (BEZ pola author i BEZ id)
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
    WHERE g.recipient = v_participant.assigned_to;

    -- Pomysły dodane przez zalogowanego użytkownika (z id do ewentualnego usunięcia)
    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', g.id,
                'recipient', g.recipient,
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
    WHERE g.author = v_participant.name;

    RETURN jsonb_build_object(
        'participant', jsonb_build_object(
            'name', v_participant.name,
            'assigned_to', v_participant.assigned_to
        ),
        'family_members', v_family_members,
        'ideas_for_assigned', v_ideas_for_assigned,
        'my_ideas', v_my_ideas
    );
END;
$$;

-- 4b. Dodanie pomysłu na prezent (author wyliczany po stronie serwera z PIN-u)
CREATE OR REPLACE FUNCTION public.add_gift_idea(
    p_pin text,
    p_recipient text,
    p_title text,
    p_link text DEFAULT NULL,
    p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pin text := upper(btrim(coalesce(p_pin, '')));
    v_author text;
    v_recipient text := btrim(coalesce(p_recipient, ''));
    v_title text := btrim(coalesce(p_title, ''));
    v_link text := nullif(btrim(coalesce(p_link, '')), '');
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
    v_inserted public.gift_ideas%ROWTYPE;
BEGIN
    SELECT p.name
    INTO v_author
    FROM public.participants p
    WHERE p.pin = v_pin
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_PIN' USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.participants p WHERE p.name = v_recipient) THEN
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

    INSERT INTO public.gift_ideas (recipient, author, title, link, note)
    VALUES (v_recipient, v_author, v_title, v_link, v_note)
    RETURNING * INTO v_inserted;

    RETURN jsonb_build_object(
        'id', v_inserted.id,
        'recipient', v_inserted.recipient,
        'title', v_inserted.title,
        'link', v_inserted.link,
        'note', v_inserted.note,
        'created_at', v_inserted.created_at
    );
END;
$$;

-- 4c. Usunięcie własnego pomysłu na prezent
CREATE OR REPLACE FUNCTION public.delete_gift_idea(
    p_pin text,
    p_idea_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pin text := upper(btrim(coalesce(p_pin, '')));
    v_author text;
BEGIN
    SELECT p.name
    INTO v_author
    FROM public.participants p
    WHERE p.pin = v_pin
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_PIN' USING ERRCODE = 'P0001';
    END IF;

    DELETE FROM public.gift_ideas
    WHERE id = p_idea_id
      AND author = v_author;

    RETURN FOUND;
END;
$$;

-- Uprawnienia wywoływania RPC wyłącznie dla zdefiniowanych funkcji
REVOKE ALL ON FUNCTION public.get_santa_dashboard(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.add_gift_idea(text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_gift_idea(text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_santa_dashboard(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_gift_idea(text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_gift_idea(text, uuid) TO anon, authenticated;

-- ============================================================================
-- PRZYKŁADOWE WSTAWIENIE UCZESTNIKÓW (wygeneruj własne za pomocą scripts/generate-draw.mjs)
-- Uwaga: wstawienie w jednej transakcji (BEGIN ... COMMIT) pozwala odroczyć
-- sprawdzanie klucza obcego assigned_to do końca transakcji (DEFERRABLE).
-- ============================================================================
-- BEGIN;
-- INSERT INTO public.participants (name, pin, assigned_to) VALUES
--     ('Anna',  'A7K9P2', 'Tomek'),
--     ('Marek', 'M4R8Q3', 'Kasia'),
--     ('Kasia', 'K2W6N5', 'Anna'),
--     ('Tomek', 'T9X3V7', 'Marek');
-- COMMIT;

-- ============================================================================
-- WSKAZÓWKA NA KOLEJNY ROK (reset bazy przed nowym losowaniem):
-- ============================================================================
-- TRUNCATE TABLE public.gift_ideas, public.participants;
