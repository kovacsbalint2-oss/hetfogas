# Hétfogás

Családi heti menütervező: hét reggeli és hét vacsora, mindegyik legfeljebb 20 perc, a hozzávalók pedig a Kifli-kosárba kerülnek.

## Mi van a repóban

| Hely | Tartalom |
| --- | --- |
| `src/` | Az alkalmazás forrása modulokban: sablon, stíluslap, JavaScript. |
| `app/index.html` | Az összeállított, egyfájlos alkalmazás. **Generált fájl**, ne szerkeszd kézzel. |
| `landing/index.html` | A bemutatkozó oldal. Önállóan, bármilyen statikus tárhelyről működik. |
| `tests/` | Egységtesztek, integrációs tesztek, képernyőkép-készítő. |
| `build.js` | A `src/` tartalmából előállítja az `app/index.html` fájlt. |

## Miért egy fájl a kimenet

Az alkalmazás Claude-artifactként fut, ami egyetlen HTML-dokumentumot vár beágyazott CSS-sel és JavaScripttel. A forrás ezért modulokban él, a közzétett fájl pedig ebből készül:

```
npm install
npm run build   # src/ → app/index.html
npm test        # build, majd az összes teszt
npm run check   # az app/index.html naprakész-e a forráshoz képest
```

## A forrás felépítése

A modulok ebben a sorrendben épülnek egymásra (`src/js/`):

| Modul | Felelősség |
| --- | --- |
| `constants.js` | Szabályok, határértékek, kulcsok. Minden szám egy helyen. |
| `sample-week.js` | A mintahét adatai. |
| `domain.js` | Tiszta üzleti logika: bemenet-ellenőrzés, heti szabályok, bevásárlólista, árszámítás, Kifli-válaszok értelmezése. Nem nyúl a DOM-hoz és nem olvas globális állapotot. |
| `services.js` | A Claude futtatókörnyezet képességei (nyelvi modell, Kifli-csatlakozó), egységes `AppError` hibákkal és hibaüzenetekkel. |
| `state.js` | Állapotkezelő: ellenőrzött betöltés, egyetlen módosítási pont, sorba állított megosztott mentés. |
| `prompts.js` | A nyelvi modellnek küldött kérések szövege. |
| `dom.js` | DOM-segédek. Minden szöveg szövegcsomópontként kerül az oldalra. |
| `views.js` | Nézetek: az állapotból rajzolnak, állapotot nem módosítanak. |
| `actions.js` | Felhasználói műveletek: generálás, csere, árak, kosár. |
| `main.js` | Események bekötése és indulás. |

## Mire épít futás közben

A következő funkciók a Claude futtatókörnyezetére (`window.claude`) épülnek, ezért sima böngészőben nem működnek:

- heti menü generálása és étel cseréje, főzési útmutató, tápértékbecslés (`sample`),
- Kifli-árak és kosártöltés a felhasználó saját Kifli-csatlakozóján át (`mcp`; eszközök: `batch_search_products`, `add_items_to_cart`, `get_checkout_link`),
- megosztott állapot a családtagok között (`db`).

Claude nélkül a mintahét, a hozzávalók, a rövid elkészítési lépések, a bevásárlólista és a beállítások érhetők el; az állapot a böngésző `localStorage`-ében marad.

## Fontos viselkedések

- **Nem megbízható adat:** minden, ami a nyelvi modelltől, a Kiflitől, a böngészős mentésből vagy a megosztott tárból jön, a `Domain.parse*` függvényeken megy át. Ami nem érvényes, kimarad. A generált ételek pontatlan számait megengedően olvassa („15 perc", „ízlés szerint"), irreális értéket nem enged át.
- **Generált hét:** a kód ellenőrzi a heti szabályokat, a visszautasított ételeket és az ismétlődést. Sértés esetén egyszer újrakéri a hetet a hibák felsorolásával; ha másodszorra is sért, elfogadja, és kiírja, mit nem teljesít.
- **Kosár:** az alkalmazás soha nem ad le rendelést. Elavult árakkal nem tölt; ha ebből a hétből már töltött, megerősítést kér. A kosárba írást hiba után nem ismétli magától.
- **Megosztás:** az eszköz megjegyzi, melyik megosztott állapottal volt utoljára szinkronban. Ha a megosztott állapot ennél újabb, azt tölti be, akkor is, ha közben helyben történt módosítás (például a tár késői válasza előtt). Ugyanazon a héten az utolsó írás nyer; másik eszköz új hetét nem írja felül, kivéve ha itt éppen most kért új hetet a felhasználó. A sikertelen megosztás látszik a felületen, és a következő egyeztetéskor pótlódik.

## Tesztek

| Fájl | Mit ellenőriz |
| --- | --- |
| `tests/domain.test.js` | A tiszta logika egységtesztjei böngésző nélkül: alapkészlet-szűrés, összevonás, szabályok, bemenet-ellenőrzés, régi mentések betöltése, árszámítás, Kifli-válaszok, kosárlink. |
| `tests/app.test.js` | Az összeállított alkalmazás jsdomban, utánzott Claude-, Kifli- és megosztott-tár képességekkel: árak, kosár, elavulás, generálás újrakéréssel, csere, visszajelzés és fókusz, sérült mentés, megosztás, beállítások, HTML-befecskendezés elleni védelem. |
| `tests/screenshots.py` | Képernyőképek az alkalmazásról és a bemutatkozó oldalról a `tests/out` mappába (Playwright). |

A tesztek nem hívnak valódi Kifli- vagy Claude-szolgáltatást, ezért azt nem igazolják, hogy az élő integráció működik.

## Ismert korlátok

- Az élő Kifli-integráció csak kézzel, az alkalmazásban próbálható ki.
- A megosztott állapot egyetlen dokumentum; két eszköz egyidejű, ugyanarra a hétre vonatkozó módosításai közül az utolsó marad meg.
- A hétnek nincs naptári dátuma: a napok hétfőtől vasárnapig állnak, a „Ma este” a mai nap szerinti helyet mutatja.
- A tápértékek becslések; az ételképek kategóriánkénti rajzok.
- A bemutatkozó oldalon az e-mail cím helyén helykitöltő áll.
