import { pool } from "@/lib/db";

// Hårda månadstak för betalda söktjänster. Varje tjänst har en plan som räcker till ett visst antal anrop, och ett anrop
// som gjorts kan inte tas tillbaka. Därför reserverar varje anrop en plats i databasen FÖRE anropet, i ett enda atomärt
// uttryck, så att två körningar samtidigt aldrig kan passera taket. Räknaren är en rad per tjänst och kalendermånad i
// search_usage (migration 0030), med månaden i nyckeln ("brave:2026-11"), så en ny månad börjar på noll av sig själv.
// Planens månad antas följa kalendermånaden (UTC).

export const SEARCH_PROVIDER = "brave";
export const DEFAULT_SEARCH_LIMIT = 1000;
export const SWC_PROVIDER = "searchwebcode";
/** Planen "Research" (15 USD i månaden) ger 400 sökningar. Planens månad börjar den 7:e, räknaren här den 1:a. Ändra med SEARCHWEBCODE_MONTHLY_LIMIT. */
export const DEFAULT_SWC_LIMIT = 400;

export const PLACES_AUTOCOMPLETE_PROVIDER = "places-autocomplete";
/** Autocomplete i en session som avslutas med ett gratis Place Details (bara id) kostar inget. Taket ligger under de 10 000 gratis anropen om faktureringen ändå skulle räkna dem. */
export const DEFAULT_PLACES_AUTOCOMPLETE_LIMIT = 8000;
export const PLACES_ENT_PROVIDER = "places-enterprise";
/** Enterprise-nivån (med webbadress och telefon) har bara 1 000 gratis i månaden, och insamlingen delar den. Kontrollen tar högst så här många. */
export const DEFAULT_PLACES_ENT_LIMIT = 400;
export const PLACES_PRO_PROVIDER = "places-pro";
/** Google Places Pro-nivån (sökning på namn, adress och status) har 5 000 gratis anrop i månaden. Taket ligger under det. */
export const DEFAULT_PLACES_PRO_LIMIT = 4500;

/** Räknarens nyckel för månaden: "brave:2026-11". Ren. */
export const usageKey = (now: Date = new Date(), provider: string = SEARCH_PROVIDER): string => `${provider}:${now.toISOString().slice(0, 7)}`;

const limitFrom = (env: string | undefined, fallback: number): number => {
  const n = Number(env);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

export const searchLimit = (): number => limitFrom(process.env.BRAVE_SEARCH_LIMIT, DEFAULT_SEARCH_LIMIT);
export const swcLimit = (): number => limitFrom(process.env.SEARCHWEBCODE_MONTHLY_LIMIT, DEFAULT_SWC_LIMIT);
export const placesAutocompleteLimit = (): number => limitFrom(process.env.GMB_AUTOCOMPLETE_MONTHLY_LIMIT, DEFAULT_PLACES_AUTOCOMPLETE_LIMIT);
export const placesEntLimit = (): number => limitFrom(process.env.GMB_CONFIRM_MONTHLY_LIMIT, DEFAULT_PLACES_ENT_LIMIT);
export const placesProLimit = (): number => limitFrom(process.env.GMB_CHECK_MONTHLY_LIMIT, DEFAULT_PLACES_PRO_LIMIT);

/**
 * Reserverar ett anrop hos en tjänst. True = det finns plats och räknaren är uppräknad, false = taket är nått. Ett fel
 * (till exempel att tabellen saknas) räknas också som nej: hellre inget anrop än ett utan koll.
 */
export async function reserveQuery(provider: string, limit: number, now: Date = new Date()): Promise<boolean> {
  try {
    const r = await pool.query(
      `insert into search_usage (provider, used) values ($1, 1)
       on conflict (provider) do update set used = search_usage.used + 1, updated_at = now()
       where search_usage.used < $2
       returning used`,
      [usageKey(now, provider), limit],
    );
    return (r.rowCount ?? 0) > 0;
  } catch {
    return false;
  }
}

export const reserveSearchQuery = (limit = searchLimit(), now: Date = new Date()): Promise<boolean> => reserveQuery(SEARCH_PROVIDER, limit, now);
export const reservePlacesAutocomplete = (limit = placesAutocompleteLimit(), now: Date = new Date()): Promise<boolean> => reserveQuery(PLACES_AUTOCOMPLETE_PROVIDER, limit, now);
export const reservePlacesEnt = (limit = placesEntLimit(), now: Date = new Date()): Promise<boolean> => reserveQuery(PLACES_ENT_PROVIDER, limit, now);
export const reservePlacesPro = (limit = placesProLimit(), now: Date = new Date()): Promise<boolean> => reserveQuery(PLACES_PRO_PROVIDER, limit, now);
export const reserveSwcSearch = (limit = swcLimit(), now: Date = new Date()): Promise<boolean> => reserveQuery(SWC_PROVIDER, limit, now);

/** Hur många anrop som gjorts den här månaden hos en tjänst, eller null när det inte går att läsa. */
export async function usedThisMonth(provider: string = SEARCH_PROVIDER): Promise<number | null> {
  try {
    const r = await pool.query(`select used from search_usage where provider = $1`, [usageKey(new Date(), provider)]);
    return (r.rows[0]?.used as number | undefined) ?? 0;
  } catch {
    return null;
  }
}

/** Behålls för äldre anrop: Brave-räknaren. */
export const searchUsed = (): Promise<number | null> => usedThisMonth(SEARCH_PROVIDER);
