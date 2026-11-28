// biome-ignore-all lint/correctness/noUnusedVariables: top-level bindings here are cross-file globals, used by the later classic scripts (see index.html load order)
"use strict";

// Static definitions + small pure helpers shared by the whole app: the facet catalog,
// UI label maps, escaping and Polish plurals. No DOM access, no mutable state.
// Load order (index.html): facets.js → difficulty.js → catalog.js → defs.js → render.js →
// state.js → statsview.js → app.js;
// classic deferred scripts share the global lexical environment, so top-level bindings
// declared here are visible to the later files.

// Two-level catalog: category -> ordered leaves. Generated from categories.json (the single source of
// truth) by build.mjs into catalog.js, loaded via <script> before this file — no hand-copy to drift.
const CATALOG = window.CATALOG || []; // ponytail: [] if catalog.js is missing/unbuilt → empty topic facet, not a crash

// leaf topic -> description, for the ⓘ info popovers in the Temat tree. Same source as CATALOG
// (categories.json → build.mjs), so it can't drift. {} when unbuilt → topics just get no icon.
const TOPIC_DESC = window.TOPIC_DESC || {};

// leaves under the two Geometria categories — drives the "Brudnopis w kratkę: tylko w geometrii" option
const GEOM_LEAVES = new Set(
  CATALOG.filter(([c]) => c.startsWith("Geometria")).flatMap(([, ls]) => ls)
);
const TYPE_LABELS = {
  closed_single: "Wielokrotny wybór",
  true_false: "Prawda/Fałsz",
  open: "Otwarte"
};
const SCHOOL_LABELS = { podstawowa: "Szkoła podstawowa", gimnazjum: "Gimnazjum" };
const PAGE_SIZE = 100;
const STAGES = ["szkolny", "rejonowy", "wojewodzki"];

// The faceted filters. `values(q)` mirrors build.mjs so a missing index can be
// rebuilt from DATA; `order` fixes non-alphabetical display order; `labelFor` prettifies.
// Facet keys and their values are wire format (serialized into URL hashes) — do not rename.
const VERIF_LABELS = {
  zgodne: "AI zgodne z kluczem",
  rozbiezne: "AI niezgodne z kluczem",
  podejrzany: "Klucz prawdopodobnie błędny",
  sprawdzony: "Poprawność klucza potwierdzona",
  bezklucza: "Bez klucza",
  niepewne: "Niepewna odpowiedź AI",
  nieroz: "Nierozstrzygnięte",
  anulowane: "Zadanie anulowane"
};

// which model(s) produced an answer, for labelling AI answers in the reveal
const MODEL_LABELS = {
  sonnet: "Sonnet",
  "opus+sonnet": "Sonnet + Opus",
  opus: "Opus",
  fable: "Fable",
  "sonnet+fable": "Sonnet + Fable",
  "opus+fable": "Opus + Fable",
  "opus+sonnet+fable": "Sonnet + Opus + Fable"
};

// "Rozwiązanie": the derivation's source. "z" doubles as the umbrella value (the facet was a
// plain z/bez pair once) so old sol=z links keep filtering; values are wire format (URL hash).
const SOL_LABELS = {
  z: "Z rozwiązaniem",
  klucz: "Z klucza",
  ai: "Rozwiązanie AI",
  bez: "Bez rozwiązania"
};

// "W pamięci": per-question judgements (q.mental / q.mental_hint), not a text heuristic — every
// question was solved by an Opus pass that then ruled whether a pupil could do it with nothing
// written down. Two levels only; absent = not a head task. Values are wire format (URL hash).
// The glyph doubles as the per-question marker: 🧠 you just compute it, 💡 you need the idea.
const MENTAL_LABELS = { wprost: "Od ręki", pomysl: "Z pomysłem" };
const MENTAL_GLYPH = { wprost: "🧠", pomysl: "💡" };
const MENTAL_TITLE = {
  wprost: "W pamięci — liczysz od ręki",
  pomysl: "W pamięci — jedno spostrzeżenie i zadanie się zwija"
};

// "Haczyk": per-question trap judgements (q.trap_sila / q.trap_types / q.trap_note, from the
// data/traps sidecars). Strength 3 catches a pupil who knows the method and computes carefully,
// 2 is the question's typical pitfall; trap_sila 0 = paper judged, no trap, and absent = paper not
// judged yet (regional/voivodeship so far), so "bez" never vouches for an unjudged question.
// Values are wire format (URL hash keys "haczyk" / "htyp"). The glyph is the screen-only marker.
// "Trudność" levels (Facets.difficultyLevel: bank quintiles). Keys are wire format (URL hash).
const TRUD_LABELS = {
  1: "Bardzo łatwe",
  2: "Łatwe",
  3: "Średnie",
  4: "Trudne",
  5: "Bardzo trudne"
};
const STAGE_GENITIVE = {
  szkolny: "szkolnego",
  rejonowy: "rejonowego",
  wojewodzki: "wojewódzkiego"
};
const TRAP_LABELS = { 3: "Podstępny", 2: "Typowy", bez: "Bez haczyka" };
const TRAP_GLYPH = { 3: "🪤", 2: "⚠️" };
const TRAP_TITLE = {
  3: "Haczyk — łapie nawet ucznia, który zna metodę i liczy uważnie",
  2: "Typowa pułapka — do uniknięcia zwykłą starannością"
};

// the campaign's closed type vocabulary, most frequent first (also the facet order); anything
// else (the "inne:<name>" escapes and stray off-list names) is lumped into "inne"
const TRAP_TYPE_LABELS = {
  "o-co-pytaja": "O co pytają",
  "pozorna-wlasnosc": "Pozorna własność",
  "procent-podstawa": "Podstawa procentu",
  jednostki: "Jednostki",
  "plot-i-slupki": "Płot i słupki",
  "warunek-istnienia": "Warunek istnienia",
  konwencja: "Konwencja zapisu",
  "zbior-liczb": "Rodzaj liczb",
  "kierunek-relacji": "Kierunek relacji",
  "wszystkie-przypadki": "Wszystkie przypadki",
  znak: "Znak",
  kwantyfikator: "Kwantyfikator",
  "kalendarz-czas": "Kalendarz i czas",
  rysunek: "Rysunek",
  "szczegol-bryly": "Szczegół bryły",
  zaokraglenie: "Zaokrąglenie",
  "podwojne-liczenie": "Podwójne liczenie",
  inne: "Inne"
};

// "Postęp": the user's own ✓/✗ marks. Facet values are wire format (URL hash key "post");
// the marks themselves live in localStorage (progressMarks, state.js), never in the URL.
// The chip cycles none → zrob → blad → none.
const PROG_LABELS = { zrob: "Zrobione", blad: "Do poprawy", nie: "Do zrobienia" };
const PROG_GLYPH = { zrob: "✓", blad: "✗", "": "✓" };
const PROG_NEXT = { "": "zrob", zrob: "blad", blad: "" };
const progTitle = m =>
  m?.s
    ? m.s === "zrob"
      ? `Zrobione${m.d ? ` ${m.d}` : ""} — kliknij: ✗ do poprawy`
      : `Do poprawy — zrobione z błędem${m.d ? ` ${m.d}` : ""} — kliknij, aby zdjąć oznaczenie`
    : "Oznacz jako zrobione (drugi klik: ✗ do poprawy)";

// The note's checkboxes: typical situations, by group. The ids are wire format (the `t` list
// of a progress record, in localStorage and in ⇄ exports) — add new ones, never rename. The
// "Co poszło nie tak" group follows the order of solving: reading, idea, model, arithmetic,
// the final answer, the write-up.
const NOTE_TAGS = [
  [
    "Jak poszło",
    [
      ["pamiec", "w pamięci"],
      ["podpowiedz", "z podpowiedzią"],
      ["proby", "metodą prób"],
      ["dluzej", "dłuższą drogą"],
      ["strzal", "niepewne, strzał"],
      ["szkola", "w szkole"]
    ]
  ],
  [
    "Co poszło nie tak",
    [
      ["tresc", "źle przeczytana treść"],
      ["warunek", "przeoczony warunek"],
      ["wiedza", "brak wzoru / definicji"],
      ["pomysl", "brak pomysłu, utknięcie"],
      ["rownanie", "źle ułożone równanie"],
      ["rachunek", "błąd rachunkowy"],
      ["odpowiedz", "dobry wynik, zła odpowiedź"],
      ["uzasadnienie", "niepełne uzasadnienie"]
    ]
  ],
  ["Na później", [["powtorka", "do powtórki / omówienia"]]]
];
const NOTE_TAG_LABEL = Object.fromEntries(NOTE_TAGS.flatMap(([, tags]) => tags));

// a note chip's title: the ticked situations, then the free text
const noteTitle = m =>
  [(m?.t || []).map(t => NOTE_TAG_LABEL[t]).join(", "), m?.n].filter(Boolean).join("\n") ||
  "Dodaj notatkę (np. rodzaj błędu)";

// A stored/imported progress record, normalized: a valid mark (s + its date), a non-empty
// note and the known note tags (in NOTE_TAGS order) survive; null when none does. Shared by
// the localStorage loader (syncProgressFromStorage) and the ⇄ import, so both accept the
// same shapes.
function progressRecord(o) {
  const r = {};
  if (o && (o.s === "zrob" || o.s === "blad")) {
    r.s = o.s;
    r.d = o.d;
  }
  if (o && typeof o.n === "string" && o.n.trim()) {
    r.n = o.n.trim();
  }
  const t = Array.isArray(o?.t) ? Object.keys(NOTE_TAG_LABEL).filter(id => o.t.includes(id)) : [];
  if (t.length) {
    r.t = t;
  }
  return r.s || r.n || r.t ? r : null;
}

// local calendar date, stamped on progress marks (toISOString would flip to the UTC date around midnight)
const todayISO = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

// explanations behind the ⓘ info icons; `_` is the facet-header note. Only facets/values listed here get an icon.
const FACET_INFO = {
  weryf: {
    _: "Każde zadanie zostało niezależnie rozwiązane przez AI i — tam, gdzie istnieje klucz — porównane z nim. Filtr pokazuje wynik tej weryfikacji, m.in. prawdopodobne błędy w kluczach.",
    zgodne: "Odpowiedź AI, uzyskana bez podglądania klucza, zgadza się z oficjalnym kluczem.",
    podejrzany:
      "AI podało inną odpowiedź niż klucz, a analiza AI z kluczem na widoku wskazuje na błąd po stronie organizatora — w samym kluczu albo w jego uzasadnieniu. Przy zadaniu jest wyjaśnienie.",
    sprawdzony:
      "AI początkowo podało inną odpowiedź niż klucz; analiza AI z kluczem na widoku potwierdziła, że klucz jest poprawny, a pomyliło się AI. Przy zadaniu jest wyjaśnienie pomyłki.",
    bezklucza:
      "Organizator nie opublikował klucza. Pokazywana odpowiedź pochodzi od AI — zwykle od dwóch modeli, które rozwiązały zadanie niezależnie i doszły do tego samego wyniku.",
    nieroz:
      "Odpowiedzi AI nie dało się porównać z kluczem — np. klucz jest rysunkiem, którego nie ma w danych.",
    anulowane:
      "Zadanie anulowane przez organizatora (zwykle z powodu błędu w treści) — nie ma poprawnej odpowiedzi. Weryfikacja AI nie została przeprowadzona."
  },
  fig: {
    bezsvg: "Zadania z rysunkiem rastrowym (PNG), który nie ma jeszcze wersji wektorowej (SVG)."
  },
  czas: {
    _: "Szacowany czas skupionej pracy nad zadaniem (≈1, 2, 5, 10 lub 20 minut), oceniony przez AI na podstawie rozwiązania."
  },
  trud: {
    _: "Jak trudne jest zadanie na tle całego archiwum: 1 = najłatwiejsza piąta część zadań, 5 = najtrudniejsza. Ocenę wydała AI, porównując zadania parami — to kolejność trudności, nie szansa na rozwiązanie. Przy zadaniu są słupki; kliknięcie pokazuje szczegóły."
  },
  sol: {
    _: "Skąd pochodzi pokazywane rozwiązanie: z oficjalnego klucza organizatora czy od AI.",
    klucz: "Pełne rozwiązanie z oficjalnego klucza organizatora.",
    ai: "Rozwiązanie napisał model AI — tam, gdzie klucz podał samą odpowiedź bez rozwiązania, gdzie klucza w ogóle nie ma (wtedy od AI pochodzi też odpowiedź), albo gdzie weryfikacja wskazała błąd w kluczu (wtedy wywód AI kwestionuje klucz).",
    bez: "Żadne rozwiązanie nie jest pokazywane — jest sama odpowiedź z klucza albo zadanie anulowane."
  },
  pkt: {
    _: "Schemat punktowania z klucza — za co organizator przyznawał kolejne punkty. Pokazywany razem z odpowiedzią, jest tylko tam, gdzie klucz go wydrukował."
  },
  powt: {
    _: "Zadania, które pojawiają się w archiwum więcej niż raz. Klik w chip ×N/~N przy zadaniu pokazuje wszystkie wystąpienia.",
    duplikat:
      "To samo zadanie wydrukowane także na innym arkuszu, czasem z przetasowanymi odpowiedziami lub drobnie przeredagowane — chip ×N.",
    wariant:
      "Ten sam schemat zadania z innymi liczbami (lub w innym ujęciu) na innym arkuszu — rozwiązanie go to nadal świeży trening — chip ~N."
  },
  post: {
    _: "Twój postęp: oznaczaj zadania przyciskiem ✓ przy zadaniu (drugi klik: ✗ do poprawy), a „✓ widoczne” oznacza cały aktualny zestaw naraz (tylko dla listy z „Pokaż id”). Oznaczenia są zapisywane w tej przeglądarce, nie w linku; przeniesiesz je na inne urządzenie przyciskiem ⇄ obok.",
    zrob: "Zadania oznaczone ✓. Dokładny duplikat zrobionego zadania (chip ×N) też liczy się jako zrobiony.",
    blad: "Zadania oznaczone ✗ — zrobione z błędem, warte ponownego podejścia.",
    nie: "Zadania bez oznaczenia ✓/✗."
  },
  uwagi: {
    _: "Twoje notatki do zadań (✎ przy zadaniu): z notatką albo z zaznaczoną sytuacją, np. „błąd rachunkowy” czy „do powtórki”. Kilka zaznaczonych = którakolwiek. Zapisane w tej przeglądarce, jak oznaczenia ✓/✗; na liście są tylko sytuacje, które już się pojawiły."
  },
  haczyk: {
    _: "Zadania z haczykiem: cechą treści lub odpowiedzi, na której traci punkt nawet uczeń, który zna potrzebną matematykę — przez czytanie, przeoczony warunek albo znaną pułapkę. Ocenę wydała AI. Przy zadaniu jest 🪤/⚠️; kliknięcie pokazuje, na czym polega haczyk (bez wyniku). Na razie tylko etap szkolny.",
    3: "Łapie nawet ucznia, który zna metodę i liczy uważnie — pułapka siedzi w treści, warunku albo pojęciu.",
    2: "Typowa pułapka tego zadania, do uniknięcia zwykłą starannością.",
    bez: "Zadania ocenione, w których AI nie znalazła haczyka. Nie obejmuje etapów jeszcze nieocenionych."
  },
  htyp: {
    _: "Na czym polega haczyk; zadanie może mieć kilka rodzajów.",
    "o-co-pytaja":
      "Pytanie dotyczy innej osoby, chwili lub wielkości niż ta, którą naturalnie się liczy.",
    "pozorna-wlasnosc":
      "Coś wygląda na prawdziwe, a nie jest — np. liczba „wyglądająca na pierwszą”.",
    "procent-podstawa":
      "Od czego liczy się procent: punkty procentowe, „o” czy „do”, stara czy nowa wartość.",
    jednostki: "Odpowiedź w innych jednostkach niż dane albo naturalny wynik.",
    "plot-i-slupki": "Pomyłka o jeden: odcinki a punkty, liczenie „włącznie”.",
    "warunek-istnienia":
      "Kandydat na wynik nie spełnia warunku zadania — np. nierówności trójkąta.",
    konwencja: "Konkretna konwencja zapisu lub liczenia — np. liczba cyfr k·10ⁿ, cyfry okresu.",
    "zbior-liczb": "Rodzaj liczb zmienia odpowiedź: całkowite, naturalne, różne, cyfry.",
    "kierunek-relacji": "Łatwo odwrócić relację: „razy krótszy”, „o ile starszy”, kto od kogo.",
    "wszystkie-przypadki": "Kilka rozwiązań lub konfiguracji — łatwo podać tylko jedno.",
    znak: "Minus przed nawiasem, potęga liczby ujemnej.",
    kwantyfikator: "„Co najmniej”, „dokładnie”, „zawsze” czy „może”.",
    "kalendarz-czas": "Rok przestępny, długości miesięcy, zmiana czasu.",
    rysunek: "Rysunek nie w skali albo łatwy do źle odczytania.",
    "szczegol-bryly": "Bryła bez pokrywy, grubość ścianek, wymiary zewnętrzne i wewnętrzne.",
    zaokraglenie: "„Z dokładnością do”, wartość dokładna a przybliżona.",
    "podwojne-liczenie": "Coś policzone dwa razy: pary, część wspólna dwóch grup.",
    inne: "Haczyki spoza listy."
  },
  pamiec: {
    _: "Zadania do policzenia bez kartki. Każde zadanie zostało w tym celu rozwiązane przez AI, która oceniła, czy da się je zrobić w głowie — nie decyduje o tym ani długość treści, ani wielkość liczb. Przy zadaniu jest 🧠/💡 i podpowiedź, od czego zacząć.",
    wprost:
      "Liczysz wprost: krótki rachunek, odczyt z rysunku albo kilka prostych kroków. Bez triku, ale i bez kartki.",
    pomysl:
      "Na kartce byłaby dłuższa robota, ale jedno spostrzeżenie zwija zadanie do kilkunastu sekund. To sedno zasady „najpierw uprość, potem licz”."
  }
};

// `weryf` values for a question with no official key — its own function only to keep the
// facet below under Biome's complexity limit
const keylessVerif = (q, m) => {
  // an annulled question has no key because there is nothing to answer — a different gap than
  // a paper published without answers, and the AI answers on it mean nothing
  if (q.annulled) {
    return ["anulowane"];
  }
  return m.corroborated === false ? ["bezklucza", "niepewne"] : ["bezklucza"];
};
const FACETS = [
  // first, right under the "Pokaż id" box — the daily-driver during training
  {
    key: "post",
    label: "Postęp",

    // the user's own ✓/✗ marks (progressMarks — device state, not the data; this facet's
    // INDEX slice is rebuilt on every change, see rebuildProgressIndex); a mark on an
    // exact duplicate counts too — the same question reprinted is not new work
    values: q => [Facets.progressStatus(q.hash, q.dup, progressMarks)],
    order: ["zrob", "blad", "nie"],
    labelFor: v => PROG_LABELS[v] || v
  },
  {
    key: "uwagi",
    label: "Notatka",

    // the note tags of the user's own notes (device state like Postęp; INDEX slice rebuilt
    // with it); only the tags in use are listed, see rebuildProgressIndex
    values: q => Facets.noteValues(progressMarks.get(q.hash)),
    order: ["notatka", ...Object.keys(NOTE_TAG_LABEL)],
    labelFor: v => (v === "notatka" ? "z notatką" : NOTE_TAG_LABEL[v] || v),
    groupOf: v => NOTE_TAGS.find(([, tags]) => tags.some(([id]) => id === v))?.[0]
  },
  { key: "topic", label: "Temat", values: q => q.topics || [] },
  { key: "etap", label: "Etap", values: q => [q.stage], order: STAGES },
  { key: "woj", label: "Województwo", values: q => [q.wojewodztwo] },
  { key: "year", label: "Rok", values: q => [q.school_year] },
  {
    key: "points",
    label: "Punkty",
    values: q => [String(q.points)],
    numeric: true,
    labelFor: v => `${v}p`
  },
  {
    key: "czas",
    label: "Czas",

    // est_min: the time-bucket campaign's estimate (data/time/ sidecars, merged by build.mjs)
    values: q => (q.est_min ? [String(q.est_min)] : []),
    numeric: true,
    labelFor: v => `≈${v} min`
  },
  {
    key: "trud",
    label: "Trudność",

    // trud_pct: the Trudność campaign's percentile (data/difficulty/ sidecars, merged by build.mjs)
    values: q => {
      const l = Facets.difficultyLevel(q.trud_pct);
      return l ? [String(l)] : [];
    },
    order: ["1", "2", "3", "4", "5"],
    labelFor: v => TRUD_LABELS[v] || v
  },
  {
    key: "form",
    label: "Forma",
    values: q => [q.type],
    order: Object.keys(TYPE_LABELS),
    labelFor: v => TYPE_LABELS[v] || v
  },
  {
    key: "fig",
    label: "Rysunek",
    values: q => {
      const o = [q.figures?.length ? "z" : "bez"];

      // figsvg ⊆ figures, so a length mismatch means some bitmap still lacks an SVG redraw
      if (q.figures?.length && (q.figsvg?.length || 0) < q.figures.length) {
        o.push("bezsvg");
      }
      return o;
    },
    order: ["z", "bezsvg", "bez"],
    labelFor: v =>
      v === "z" ? "Z rysunkiem" : v === "bezsvg" ? "Bez wersji wektorowej" : "Bez rysunku"
  },
  {
    key: "pamiec",
    label: "W pamięci",

    // the data's own judgement — the per-question display override (mentalOverrides) deliberately
    // does not filter: it only turns the marker on/off on screen and in print
    values: q => (q.mental ? [q.mental] : []),
    order: ["wprost", "pomysl"],
    labelFor: v => MENTAL_LABELS[v] || v
  },
  {
    key: "haczyk",
    label: "Haczyk",
    values: q => (q.trap_sila == null ? [] : [q.trap_sila ? String(q.trap_sila) : "bez"]),
    order: ["3", "2", "bez"],
    labelFor: v => TRAP_LABELS[v] || v
  },
  {
    key: "htyp",
    label: "Rodzaj haczyka",
    values: q => [...new Set((q.trap_types || []).map(t => (TRAP_TYPE_LABELS[t] ? t : "inne")))],
    order: Object.keys(TRAP_TYPE_LABELS),
    labelFor: v => TRAP_TYPE_LABELS[v] || v
  },
  {
    key: "sol",
    label: "Rozwiązanie",

    // the derivation's source: the key's own, or the AI's — the sol_ai campaign on keyed
    // questions, the verification model's stand-in on keyless ones, and the KEY_WRONG
    // dissent: with the key adjudicated wrong, the AI's derivation is the only trustworthy
    // one and the reveal shows it by default. Other dissent-only questions stay "bez" —
    // for KEY_CORRECT the AI erred, and a derivation known to be wrong is not a solution.
    values: q => {
      if (q.answer?.solution_html) {
        return ["z", "klucz"];
      }
      const hasKey = q.answer?.correct != null && q.answer.correct !== "";
      if (
        q.sol_ai ||
        (!hasKey && q.answer?.model?.solution_html) ||
        (q.suspect_verdict === "KEY_WRONG" && q.answer?.model?.solution_html)
      ) {
        return ["z", "ai"];
      }
      return ["bez"];
    },
    order: ["z", "klucz", "ai", "bez"],
    labelFor: v => SOL_LABELS[v] || v
  },
  {
    key: "pkt",
    label: "Punktacja",

    // the key's own scoring scheme (answer.rubric_html) — many keys print none
    values: q => [q.answer?.rubric_html ? "z" : "bez"],
    order: ["z", "bez"],
    labelFor: v => (v === "z" ? "Ze schematem" : "Bez schematu")
  },
  {
    key: "powt",
    label: "Powtórki",

    // build.mjs stamps the clusters into q.dup / q.sim; a question can be in both
    values: q => {
      const o = [];
      if (q.dup) {
        o.push("duplikat");
      }
      if (q.sim) {
        o.push("wariant");
      }
      return o;
    },
    order: ["duplikat", "wariant"],
    labelFor: v => (v === "duplikat" ? "Z duplikatem" : "Z wariantem")
  },
  {
    key: "annul",
    label: "Anulowane",
    values: q => [q.annulled ? "tak" : "nie"],
    order: ["nie", "tak"],
    labelFor: v => (v === "tak" ? "Anulowane" : "Nie anulowane")
  },
  {
    key: "school",
    label: "Typ szkoły",
    values: q => [q.school_type],
    order: Object.keys(SCHOOL_LABELS),
    labelFor: v => SCHOOL_LABELS[v] || v
  },

  // verification status from the blind-solve pass (answer.model.agrees / corroborated + suspect flag) — last filter
  {
    key: "weryf",
    label: "Weryfikacja AI",
    values: q => {
      const a = q.answer || {},
        m = a.model || {},
        hasKey = a.correct != null && a.correct !== "",
        o = [];
      // a key checked and confirmed is no longer suspect: those rows keep their badge and
      // explanation, but belong in `sprawdzony` (the AI erred), not among the likely-wrong keys
      if (q.suspect) {
        o.push(q.suspect_verdict === "KEY_CORRECT" ? "sprawdzony" : "podejrzany");
      }
      if (!hasKey) {
        o.push(...keylessVerif(q, m));
      } else if (m.agrees === true) {
        o.push("zgodne");
      } else if (m.agrees === false) {
        // an adjudicated dissent is settled and lives in its verdict's bucket (`podejrzany` /
        // `sprawdzony`) with an explanation; this one keeps only disputes nobody has ruled on,
        // so it is empty today and stays as the landing spot for the next blind-solve pass
        if (!q.suspect_verdict) {
          o.push("rozbiezne");
        }
      } else {
        o.push("nieroz");
      }
      return o;
    },
    order: [
      "zgodne",
      "sprawdzony",
      "podejrzany",
      "rozbiezne",
      "bezklucza",
      "niepewne",
      "nieroz",
      "anulowane"
    ],
    labelFor: v => VERIF_LABELS[v] || v
  }
];

const esc = s =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// The favicon mark derived from a sheet title: a part number ("Kąty, cz. 2: …" /
// "część 2" → "2"), else the first number, else the first letter uppercased; "" = no mark.
function markFromTitle(title) {
  const t = String(title || "");
  const part = t.match(/\b(?:cz\.?|część)\s*(\d+)/iu);
  if (part) {
    return part[1];
  }
  const num = t.match(/\d+/);
  if (num) {
    return num[0];
  }
  const letter = t.match(/\p{L}/u);
  return letter ? letter[0].toUpperCase() : "";
}

// favicon.svg with the mark as the radicand: the radical's tick is squeezed left and drawn
// thinner than in browser/favicon.svg (whose rect/grid this duplicates — keep in sync) so
// the mark can fill the space under the bar; the text's alphabetic baseline sits on the
// tick's bottom vertex, like real radical typesetting, and multi-digit marks shrink to fit.
// Inlined instead of drawn on a canvas because a file://-loaded image taints the canvas
// and toDataURL throws.
function faviconWithMarker(ch) {
  const n = [...ch].length;
  const size = n === 1 ? 20 : n === 2 ? 14 : 9;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="6.5" fill="#34406e"/>` +
    `<g stroke="#4d5b93" stroke-width="1">` +
    `<path d="M4 10H28 M4 16H28 M4 22H28 M10 4V28 M16 4V28 M22 4V28"/></g>` +
    `<path d="M2.5 16.5 L5.5 25.5 L8.5 6 L29.5 6" fill="none" stroke="#f0f2fa"` +
    ` stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<text x="19.5" y="25.5" font-family="system-ui, sans-serif" font-size="${size}"` +
    ` font-weight="600" fill="#f0f2fa" text-anchor="middle">${esc(ch)}</text>` +
    `</svg>`
  );
}

// answer.correct is plain text (escape it — answers like "a < b" would otherwise eat the
// rest of the line as a bogus tag), optionally with raw MathML islands anywhere in the
// string ("a) 12 cm, b) <math…"): pass the islands through, escape the text between them.
// The capturing group makes split() interleave text (even indices) with islands (odd).
const answerHtml = v =>
  String(v)
    .split(/(<math[\s\S]*?<\/math>)/)
    .map((s, i) => (i % 2 ? s : esc(s)))
    .join("");

const idList = s => (s.match(/[0-9a-f]{8}/gi) || []).map(x => x.toLowerCase());

const scratchGlyph = s => (s === "half" ? "½" : s === "full" ? "1" : "–");

// per-question figure size: the –/+ buttons nudge an integer step, each ~15%, clamped so a
// figure can't shrink away or blow up. 0 = default (never stored/serialized). Applied as CSS
// zoom, which scales any figure (width attr or not) and reflows — unlike transform: scale.
const FIG_STEP_MIN = -6,
  FIG_STEP_MAX = 10;
const clampFigStep = n => Math.max(FIG_STEP_MIN, Math.min(FIG_STEP_MAX, n));
const figZoom = step => (1.15 ** step).toFixed(3);

// what the global brudnopis mode gives one question: short-closed (phalf) → half, else full; half/full force it
const autoScratch = (phalf, mode) =>
  mode === "half" ? "half" : mode === "full" ? "full" : phalf ? "half" : "full";
const scratchTitle = (override, auto) =>
  "Brudnopis dla tego zadania: " +
  (override === "half"
    ? "pół strony (wymuszone)"
    : override === "full"
      ? "cała strona (wymuszone)"
      : `domyślny — ${auto === "half" ? "pół strony" : "cała strona"}`);

const capitalize = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Polish plurals — isPolishFew = the 2/3/4 branch (not 12–14); the "one" form covers 1 (and 2–4 too here)
const isPolishFew = n => n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14);
const pluralQuestions = n => (n === 1 ? "zadanie" : isPolishFew(n) ? "zadania" : "zadań");
const pluralSelected = n => (n === 1 || isPolishFew(n) ? "zaznaczone" : "zaznaczonych");
const pluralTopics = n => (n === 1 ? "temat" : isPolishFew(n) ? "tematy" : "tematów");
const pluralMarks = n => (n === 1 ? "oznaczenie" : isPolishFew(n) ? "oznaczenia" : "oznaczeń");

// est_min sums for the summary line: minutes under an hour, then "2h 3min" / "1d 2h 49min"
// (zero components dropped: 120 → "2h")
const fmtMin = m => {
  if (m < 60) {
    return `${m} min`;
  }
  const d = Math.floor(m / 1440),
    h = Math.floor((m % 1440) / 60),
    min = m % 60;
  return [d ? `${d}d` : "", h ? `${h}h` : "", min ? `${min}min` : ""].filter(Boolean).join(" ");
};

const debounce = (fn, ms) => {
  let t;
  return () => {
    clearTimeout(t);
    t = setTimeout(fn, ms);
  };
};
