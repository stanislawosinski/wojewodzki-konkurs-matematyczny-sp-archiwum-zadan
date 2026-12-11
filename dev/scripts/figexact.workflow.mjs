export const meta = {
  name: 'figexact',
  description: 'Exact-figure pass: Opus judges whether each plane-geometry figure matches its data and draws an exact overlay SVG where it does not (one agent per in-<N>.json)',
  phases: [{ title: 'Judge+draw', detail: 'one agent per in-<N>.json → wynik-<N>.json + exact/*.svg' }],
}

// args: { dir, agents, measure, only?: [N] }  (tolerate a JSON-string args)
// dir — the run dir written by dev/scripts/figexact-prepare.py; measure — absolute path of
// dev/scripts/figmeasure.py. Resumable per agent: each writes its own wynik-<N>.json; rerun the
// ones dev/scripts/figexact-collect.py reports missing with `only`. Pass inline (the Workflow tool
// refuses a scriptPath outside the session's dirs). See data/figexact/README.md.
const X = typeof args === 'string' ? JSON.parse(args) : (args || {})
const { dir, agents, measure, only } = X
if (!dir || !measure || !Number.isInteger(agents)) throw new Error('args: { dir, agents, measure, only? }')
const ids = Array.isArray(only) && only.length ? only : Array.from({ length: agents }, (_, i) => i + 1)

const prompt = (n) => `Sprawdzasz, czy rysunki w zadaniach konkursowych z geometrii (szkoła podstawowa, Polska) są narysowane zgodnie z danymi, i tam, gdzie nie są, rysujesz wersję dokładną. Cel jest dydaktyczny: pokazać uczniowi, że rysunkom w zadaniach nie można ufać — część jest celowo niedokładna (np. żeby nie było widać, że trójkąt jest równoboczny), część przypadkiem sugeruje coś fałszywego.

Plik ${dir}/in-${n}.json zawiera zadania: id, tresc, odpowiedzi, klucz, rozwiazanie (wzorcowe), haczyk (notka z wcześniejszego przeglądu albo null) i rysunki — dla każdego rysunku: png (oryginał z arkusza), svg (wierne przerysowanie oryginału, te same współrzędne co PNG), dokladny (ścieżka, pod którą ewentualnie zapiszesz wersję dokładną).

Narzędzie pomiaru: python3 ${measure} <plik.svg> wypisuje wierzchołki z przypiętymi etykietami; dodaj --angle A B C (kąt przy B) i --len A B, żeby mierzyć. Punkt można podać jako "x,y".

Dla KAŻDEGO zadania i KAŻDEGO rysunku:
1. Obejrzyj PNG (Read) i przeczytaj SVG. Upewnij się, że SVG odpowiada oryginałowi.
2. Ustal z TREŚCI i danych (nie z rysunku), jakie własności figury są wyznaczone: miary kątów, równości i stosunki długości, równoległość, prostopadłość, współliniowość, styczność, położenie punktów (środek, podział w stosunku…). Rozwiązanie wzorcowe pomaga je odczytać (np. „trójkąt jest równoboczny” wynika z danych dopiero po rozumowaniu — to też się liczy).
3. Zmierz te własności na rysunku narzędziem.
4. Oceń rysunek:
   - "dokladny" — wszystko, co wyznaczone, zgadza się z rysunkiem (kąty w granicach ~4°, stosunki długości w granicach ~8%) i rysunek nie sugeruje niczego fałszywego;
   - "ukrywa" — rysunek wyraźnie odbiega od własności wynikającej z danych (np. trójkąt równoboczny narysowany jako wyraźnie nierównoboczny, kąt 60° narysowany jako 75°);
   - "falsz" — rysunek wyraźnie pokazuje własność, która z danych jest NIEPRAWDZIWA (np. kąt wygląda na prosty, a z danych ma 80°; odcinki wyglądają na równe, a nie są);
   - "nieokreslony" — dane nie wyznaczają kształtu (dowolny podobny rysunek jest poprawny) i rysunek nie sugeruje fałszu;
   - "nie-dotyczy" — rysunek nie jest figurą geometryczną, którą da się „wyprostować” (wykres, siatka kratek, schemat, zdjęcie, oś liczbowa) albo rysunek bryły w rzucie, albo jeden rysunek służy kilku wariantom zadania.
   Rysunek może jednocześnie ukrywać i sugerować fałsz — wtedy rodzaj ["ukrywa","falsz"].
5. Gdy ocena to "ukrywa" lub "falsz" i dane wyznaczają kształt (z dokładnością do podobieństwa; wolne parametry dobierz tak, by było jak najbliżej oryginału), narysuj wersję dokładną i zapisz ją (Write) pod ścieżką "dokladny":
   - zacznij od kopii SVG przerysowania: te same width, height i viewBox, ten sam styl, te same etykiety i oznaczenia;
   - USUŃ białe tło (prostokąt na cały rysunek) — wersja dokładna jest nakładana na oryginał i musi być przezroczysta;
   - wszystkie czarne linie, wypełnienia i napisy zmień na kolor #e03131 (inne wypełnienia zostaw, ale jeśli są nieprzezroczyste, daj im fill-opacity="0.35");
   - zachowaj kotwicę: jeden odcinek (najlepiej podstawę albo najdłuższy odcinek o danej długości) zostaje DOKŁADNIE w tych samych współrzędnych; pozostałe wierzchołki przesuń tak, by spełnić dane; etykiety przesuń razem z ich wierzchołkami (to samo przesunięcie względem punktu), łuki i znaczniki kątów / równych odcinków też — wtedy na nałożeniu widać dokładnie, co się zmieniło;
   - figura ma się zmieścić w viewBox; jeśli z wybraną kotwicą wychodzi poza niego, wybierz inną kotwicę (inny odcinek, który zostaje na miejscu). Skalowanie całej figury to OSTATECZNOŚĆ — tylko gdy żadna kotwica nie pozwala się zmieścić; wtedy skaluj względem środka kotwicy możliwie najmniej i napisz to w notatce;
   - sprawdź wynik narzędziem pomiaru na pliku dokładnym: każda wyznaczona własność w granicach 0,5° / 1%.
   Jeśli kształtu nie da się wyznaczyć albo przerysowanie byłoby zbyt skomplikowane, nie rysuj i wyjaśnij w polu "notatka".

Na koniec zapisz (Write) ${dir}/wynik-${n}.json — lista obiektów, po jednym na rysunek:
{"id": "<id zadania>", "rysunek": "<nazwa pliku png bez ścieżki>", "ocena": "dokladny|ukrywa|falsz|nieokreslony|nie-dotyczy", "rodzaj": ["ukrywa"] (albo [], ["falsz"], ["ukrywa","falsz"]), "wlasnosci": [{"co": "∠ACB", "z_danych": "60°", "na_rysunku": "74,8°", "dokladny": "60,0°"}, {"co": "|AC|:|BC|", "z_danych": "1", "na_rysunku": "1,31", "dokladny": "1,00"}], "notatka": "<po polsku, ≤140 znaków: co na rysunku jest nie tak, np. 'Na rysunku kąt C ma ok. 75°, a z danych wynika 60° — trójkąt jest równoboczny.' — dla 'dokladny' / 'nieokreslony' krótko dlaczego>", "dokladny": "<ścieżka zapisanego pliku albo null>"}
W "wlasnosci" wpisz tylko własności wyznaczone przez dane; "dokladny" w nich tylko gdy narysowałeś wersję dokładną. Odpowiedz jednym słowem: gotowe.`

phase('Judge+draw')
await parallel(ids.map((n) => () => agent(prompt(n), { label: `figexact ${n}`, phase: 'Judge+draw' })))
log(`Agents run: ${ids.length}. Next: python3 dev/scripts/figexact-collect.py --dir ${dir}`)
return { agents: ids }
