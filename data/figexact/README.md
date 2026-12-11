# Kampania „Rysunki dokładne” — sidecary

Część rysunków w arkuszach jest celowo albo przypadkiem niedokładna: trójkąt równoboczny
narysowany krzywo, żeby nie było tego widać, kąt 28° narysowany jak 52° (czyli jak jedna z
błędnych odpowiedzi). Ta kampania sprawdza rysunki zadań z geometrii płaskiej z danymi i tam,
gdzie się rozjeżdżają, rysuje wersję dokładną. Służy do pokazania uczniowi, że rysunkom nie
można ufać — **domyślnie przeglądarka zawsze pokazuje oryginał**.

Jeden plik na arkusz, tak samo nazwany jak `data/questions/<plik>.json`; dla każdego ocenionego
zadania lista ocen, po jednej na rysunek:

```json
{ "<question id>": [ { "rysunek": "<plik>.png", "ocena": "ukrywa", "rodzaj": ["ukrywa"],
    "notatka": "α na rysunku ma ok. 53° — wygląda jak odpowiedź A (52°), a z danych wynika 28°.",
    "wlasnosci": [ { "co": "α", "z_danych": "28°", "na_rysunku": "53,3°", "dokladny": "28,0°" } ] } ] }
```

| `ocena` | znaczenie |
|---------|-----------|
| `dokladny` | to, co wyznaczają dane, zgadza się z rysunkiem (kąty ~4°, stosunki ~8%) |
| `ukrywa` | rysunek wyraźnie odbiega od własności wynikającej z danych |
| `falsz` | rysunek pokazuje własność, która z danych jest nieprawdziwa |
| `nieokreslony` | dane nie wyznaczają kształtu, rysunek niczego fałszywego nie sugeruje |
| `nie-dotyczy` | kratki, wykres, oś, bryła w rzucie, rysunek do kilku wariantów zadania |

`wlasnosci` — tylko własności wyznaczone przez dane, zmierzone na rysunku
(`dev/scripts/figmeasure.py`) i, gdy jest wersja dokładna, na niej. Brak wpisu = nieoceniony.

Wersje dokładne: `browser/figures/exact/<plik>.svg` — kopia przerysowania
(`browser/figures/svg/`) z tym samym viewBox, bez tła, w kolorze #e03131, z jednym odcinkiem
(kotwicą) w tych samych współrzędnych, więc nałożona na oryginał pokazuje, co się przesuwa.
`browser/build.mjs` daje do shardu `figexact` (rysunki z wersją dokładną) i `fx_note` (ich
notatki); przycisk 📐 jest w odsłoniętej odpowiedzi, bo wersja dokładna często zdradza wynik.
Stan przycisku nie jest nigdzie zapisywany (bez nowych formatów URL / localStorage).

## Jak oceniać kolejne zadania

```sh
python3 dev/scripts/figexact-prepare.py --name <nazwa>     # nieocenione, 5 zadań na agenta
# Workflow: dev/scripts/figexact.workflow.mjs (wkleić inline), args {dir, agents, measure}
python3 dev/scripts/figexact-collect.py --dir dev/work/figexact/<nazwa>
cd browser && node build.mjs
```

`collect` wypisuje brakujących agentów (ponowić z `only`) i odrzuca wersje dokładne, które nie
pasują do przerysowania (inny viewBox, zostawione białe tło albo czerń).

## Przebiegi

| data | co | zadań | wersji dokładnych |
|------|----|-------|-------------------|
| 2026-12-10 | pilot: 15 z flagą haczyka `rysunek` / `pozorna-wlasnosc` + 15 losowych | 30 | 11 |
| 2026-12-10 | reszta geometrii płaskiej z przerysowaniem (110 agentów, ~6,8 mln tokenów, 11 min) | 548 | 136 |

Razem 578 zadań, 591 rysunków: `dokladny` 310, `ukrywa` 139, `nie-dotyczy` 77, `nieokreslony` 54,
`falsz` 11; wersje dokładne dla 147 zadań (8 z nich przeskalowanych, bo inaczej nie mieściły się w
rysunku — nakładają się gorzej). Bryły (geometria przestrzenna) nie były oceniane.
