// ============================================================================
// Konfiguracja połączenia z Supabase
// ============================================================================
// Uzupełnij poniższe dwie wartości danymi ze swojego projektu Supabase:
//   Supabase Dashboard -> Project Settings -> Data API / API Keys
//   (lub przycisk "Connect" -> App Frameworks / API)
//
// UWAGA: Wklej wyłącznie klucz publiczny `anon` / `publishable` (NIGDY `service_role`).
// Bezpieczeństwo danych zapewnia baza danych (RLS + funkcje RPC po PIN-ie).
// ============================================================================

window.SANTA_CONFIG = {
    SUPABASE_URL: 'https://aucxjujxrhdgqkcxesju.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_RAGGvVP8vrjiYe8P7uZz2w_Hv0fClLu'
};
