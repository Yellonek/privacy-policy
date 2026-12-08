/**
 * Generator losowania Secret Santa (Node.js ESM, zero zewnętrznych zależności).
 *
 * Uruchomienie:
 *   node scripts/generate-draw.mjs
 *
 * Skrypt:
 *   1. Losuje przypisania bez powtórzeń, bez wylosowania samego siebie
 *      oraz z uwzględnieniem opcjonalnych wykluczeń (np. małżeństw lub zeszłego roku).
 *   2. Generuje unikalne PIN-y dla każdego uczestnika.
 *   3. Wypisuje gotowe zapytanie SQL (BEGIN; INSERT ...; COMMIT;) do wklejenia w Supabase
 *      oraz prywatne linki ?pin=... do wysłania uczestnikom.
 *
 * UWAGA: Nie zapisuj ani nie commituj wyniku działania tego skryptu do publicznego repozytorium!
 */

import { randomInt } from 'node:crypto';

// ============================================================================
// KONFIGURACJA UCZESTNIKÓW I WYKLUCZEŃ
// ============================================================================

const PARTICIPANTS = [
    'Michał',
    'Paulina',
    'Danuta',
    'Mirek',
    'Szymon',
    'Kasia M',
	'Marcin',
	'Kasia',
	'Hania'
];

// Wykluczenia obustronne (np. pary / małżeństwa: Anna nie wylosuje Marka i Marek nie wylosuje Anny)
const EXCLUDED_PAIRS = [
];

// Wykluczenia jednostronne [kto, kogoNieMożeWylosować] (np. zeszłoroczne losowanie)
const EXCLUDED_DIRECTED = [
];

const PIN_LENGTH = 6;

// Czytelny zestaw znaków (bez mylących 0/O, 1/I/L).
// Jeśli wolisz same cyfry, użyj: const PIN_CHARSET = '0123456789';
const PIN_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Adres Twojej strony na GitHub Pages (do wygenerowania gotowych linków ?pin=...)
const APP_URL = 'https://yellonek.github.io/privacy-policy/';

// ============================================================================
// LOGIKA LOSOWANIA I WALIDACJI
// ============================================================================

function shuffle(items) {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = randomInt(0, i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function validateConfig(participants, excludedPairs, excludedDirected) {
    if (!Array.isArray(participants) || participants.length < 2) {
        throw new Error('Lista PARTICIPANTS musi zawierać co najmniej 2 uczestników.');
    }

    const trimmed = participants.map((name) => String(name).trim());
    if (trimmed.some((name) => !name)) {
        throw new Error('Imię uczestnika nie może być puste.');
    }

    const uniqueNames = new Set(trimmed);
    if (uniqueNames.size !== trimmed.length) {
        throw new Error('Imiona uczestników w PARTICIPANTS muszą być unikalne.');
    }

    const forbidden = new Map(trimmed.map((name) => [name, new Set([name])]));

    for (const pair of excludedPairs) {
        if (!Array.isArray(pair) || pair.length !== 2) {
            throw new Error(`Nieprawidłowy wpis w EXCLUDED_PAIRS: ${JSON.stringify(pair)}`);
        }
        const [a, b] = pair.map((x) => String(x).trim());
        if (!uniqueNames.has(a) || !uniqueNames.has(b)) {
            throw new Error(`Nieznany uczestnik w EXCLUDED_PAIRS: ${a}, ${b}`);
        }
        forbidden.get(a).add(b);
        forbidden.get(b).add(a);
    }

    for (const edge of excludedDirected) {
        if (!Array.isArray(edge) || edge.length !== 2) {
            throw new Error(`Nieprawidłowy wpis w EXCLUDED_DIRECTED: ${JSON.stringify(edge)}`);
        }
        const [giver, blocked] = edge.map((x) => String(x).trim());
        if (!uniqueNames.has(giver) || !uniqueNames.has(blocked)) {
            throw new Error(`Nieznany uczestnik w EXCLUDED_DIRECTED: ${giver} -> ${blocked}`);
        }
        forbidden.get(giver).add(blocked);
    }

    return { names: trimmed, forbidden };
}

function solveDraw(names, forbidden) {
    // Sortujemy od osób z największą liczbą wykluczeń (MRV heuristic) dla szybkiego znajdowania rozwiązania
    const orderedGivers = shuffle(names).sort(
        (a, b) => forbidden.get(b).size - forbidden.get(a).size
    );

    const usedReceivers = new Set();
    const assignments = new Map();

    function backtrack(index) {
        if (index === orderedGivers.length) {
            return true;
        }

        const giver = orderedGivers[index];
        const blocked = forbidden.get(giver);
        const candidates = shuffle(names).filter(
            (candidate) => !usedReceivers.has(candidate) && !blocked.has(candidate)
        );

        for (const receiver of candidates) {
            usedReceivers.add(receiver);
            assignments.set(giver, receiver);

            if (backtrack(index + 1)) {
                return true;
            }

            assignments.delete(giver);
            usedReceivers.delete(receiver);
        }

        return false;
    }

    if (!backtrack(0)) {
        throw new Error(
            'Nie można ułożyć prawidłowego losowania przy podanych wykluczeniach. Zmniejsz liczbę wykluczeń lub dodaj uczestników.'
        );
    }

    return assignments;
}

function generateUniquePins(count, length, charset) {
    if (length < 4 || length > 12) {
        throw new Error('PIN_LENGTH musi mieścić się w przedziale 4–12.');
    }
    if (charset.length < 4) {
        throw new Error('PIN_CHARSET musi zawierać co najmniej 4 różne znaki.');
    }

    const pins = new Set();
    const maxAttempts = count * 500;
    let attempts = 0;

    while (pins.size < count) {
        attempts += 1;
        if (attempts > maxAttempts) {
            throw new Error('Nie udało się wygenerować unikalnych PIN-ów. Zwiększ PIN_LENGTH.');
        }

        let pin = '';
        for (let i = 0; i < length; i += 1) {
            pin += charset[randomInt(0, charset.length)];
        }
        pins.add(pin.toUpperCase());
    }

    return [...pins];
}

function verifyResult(names, assignments, pins, forbidden) {
    const receivers = new Set();
    for (const giver of names) {
        const receiver = assignments.get(giver);
        if (!receiver) {
            throw new Error(`Brak wylosowanej osoby dla: ${giver}`);
        }
        if (giver === receiver) {
            throw new Error(`Błąd weryfikacji: ${giver} wylosował samego siebie.`);
        }
        if (forbidden.get(giver).has(receiver)) {
            throw new Error(`Błąd weryfikacji: naruszono wykluczenie ${giver} -> ${receiver}`);
        }
        receivers.add(receiver);
    }

    if (receivers.size !== names.length) {
        throw new Error('Błąd weryfikacji: powtórzona osoba na liście wylosowanych.');
    }
    if (new Set(pins).size !== names.length) {
        throw new Error('Błąd weryfikacji: duplikat PIN-u.');
    }
}

function escapeSqlString(value) {
    return String(value).replace(/'/g, "''");
}

function buildPersonalLink(baseUrl, pin) {
    const url = new URL(baseUrl);
    url.searchParams.set('pin', pin);
    return url.toString();
}

function main() {
    const { names, forbidden } = validateConfig(
        PARTICIPANTS,
        EXCLUDED_PAIRS,
        EXCLUDED_DIRECTED
    );

    const assignments = solveDraw(names, forbidden);
    const pins = generateUniquePins(names.length, PIN_LENGTH, PIN_CHARSET);
    verifyResult(names, assignments, pins, forbidden);

    const rows = names.map((name, idx) => ({
        name,
        pin: pins[idx],
        assignedTo: assignments.get(name),
        link: buildPersonalLink(APP_URL, pins[idx])
    }));

    const sqlValues = rows
        .map(
            (r) =>
                `    ('${escapeSqlString(r.name)}', '${escapeSqlString(r.pin)}', '${escapeSqlString(r.assignedTo)}')`
        )
        .join(',\n');

    console.log('====================================================================');
    console.log('1. GOTOWY KOD SQL DO WKLEJENIA W SUPABASE SQL EDITOR');
    console.log('====================================================================\n');
    console.log('BEGIN;');
    console.log('INSERT INTO public.participants (name, pin, assigned_to) VALUES');
    console.log(`${sqlValues};`);
    console.log('COMMIT;\n');

    console.log('====================================================================');
    console.log('2. PRYWATNA LISTA PIN-ÓW I LINKÓW (DO ROZESŁANIA UCZESTNIKOM)');
    console.log('UWAGA: Nie zapisuj i nie publikuj tego w publicznym repozytorium GitHub!');
    console.log('====================================================================\n');

    for (const row of rows) {
        console.log(`${row.name}:`);
        console.log(`  PIN:  ${row.pin}`);
        console.log(`  Link: ${row.link}`);
        console.log(`  (Wylosował/a: ${row.assignedTo})`);
        console.log('');
    }
}

main();
