# Hétfogás

Családi heti menütervező: hét reggeli és hét vacsora, mindegyik legfeljebb 20 perc, a hozzávalók pedig a Kifli-kosárba kerülnek.

## Két futtatási környezet, egy kódból

| Változat | Hol fut | Mit tud |
| --- | --- | --- |
| **Önálló webalkalmazás** | Saját tárhelyen, bárki regisztrálhat | Menü, csere, főzési útmutató, tápérték, bevásárlólista, háztartás megosztása meghívókóddal. Kifli-árak és kosár **nincs**. |
| **Claude-artifact** | A Claude-on belül | Ugyanez, plusz Kifli-árak és kosártöltés a néző saját Kifli-csatlakozóján át. |

A két változat ugyanazt a felületet és üzleti logikát használja; csak a platform modul különbözik (`platform.web.js`, illetve `platform.artifact.js`).

## Mi van a repóban

| Hely | Tartalom |
| --- | --- |
| `src/` | A kliens forrása modulokban: sablon, stíluslap, JavaScript, statikus oldalak. |
| `server/` | Az önálló webalkalmazás szervere: kéréskezelő, adatelérés, jelszó- és munkamenet-kezelés, nyelvimodell-kliens. |
| `api/index.js` | Belépési pont a tárhelyen (Vercel-függvény). |
| `db/schema.sql` | Az adatbázis sémája (PostgreSQL). |
| `app/index.html` | Az összeállított Claude-artifact. **Generált fájl**, ne szerkeszd kézzel. |
| `public/` | Az összeállított webalkalmazás (build kimenet, nincs a repóban). |
| `landing/index.html` | A kezdőlap. |
| `docs/elesites.md` | Élesítési útmutató lépésről lépésre. |
| `scripts/kifli-probe.js` | Próba: enged-e a Kifli saját alkalmazást regisztrálni. |
| `tests/` | Egység-, szerver- és integrációs tesztek, képernyőkép-készítő. |
| `build.js` | A `src/` tartalmából előállítja mindkét változatot. |

```
npm install
npm run dev     # helyi szerver memóriabeli adatbázissal és utánzott modellel: http://localhost:3000
npm run build   # src/ → app/index.html és public/
npm test        # build, majd az összes teszt
npm run check   # az app/index.html naprakész-e a forráshoz képest
```

## A kliens felépítése

A modulok ebben a sorrendben épülnek egymásra (`src/js/`):

| Modul | Felelősség |
| --- | --- |
| `constants.js` | Szabályok, határértékek, kulcsok. Minden szám egy helyen. |
| `sample-week.js` | A mintahét adatai. |
| `domain.js` | Tiszta üzleti logika: bemenet-ellenőrzés, heti szabályok, bevásárlólista, árszámítás. Nem nyúl a DOM-hoz és nem olvas globális állapotot. A szerver is ezt használja. |
| `errors.js` | Egységes `AppError` és a felhasználónak szóló hibaüzenetek. |
| `prompts.js` | A nyelvi modellnek küldött kérések szövege. A webes kliensbe nem kerül bele: ott a szerver építi a promptot. |
| `platform.artifact.js` / `platform.web.js` | A futtatási környezet: honnan jön a nyelvi modell, a tároló és a Kifli. |
| `state.js` | Állapotkezelő: ellenőrzött betöltés, egyetlen módosítási pont, sorba állított megosztott mentés. |
| `dom.js` | DOM-segédek. Minden szöveg szövegcsomópontként kerül az oldalra. |
| `views.js` | Nézetek: az állapotból rajzolnak, állapotot nem módosítanak. |
| `actions.js` | Felhasználói műveletek: generálás, csere, árak, kosár. |
| `main.js` | Események bekötése és indulás. |
| `account.web.js` | Fiók és háztartás a beállításokban (csak a webes változatban). |

## A szerver felépítése

| Modul | Felelősség |
| --- | --- |
| `server/app.js` | Kérésből választ készít, keretrendszer nélkül. A tárolót, a modellt és az órát kívülről kapja, ezért HTTP nélkül tesztelhető. |
| `server/repo.js` | Az egyetlen hely, ahol SQL van. |
| `server/security.js` | Jelszólenyomat (scrypt), munkamenet-azonosítók, sütik. |
| `server/llm.js` | Anthropic Messages API és JSON kiolvasása a válaszból. |
| `server/shared.js` | A kliens `domain.js` és `prompts.js` moduljait tölti be a szerveren, hogy a szabályok egy példányban létezzenek. |
| `server/node-adapter.js` | Illesztés a Node HTTP-kéréseihez: törzsméret-korlát, a látogató címének megállapítása. |
| `server/dev.js`, `server/fake-llm.js` | Helyi futtatás memóriabeli adatbázissal és utánzott modellel. |

### Biztonsági döntések

- **Jelszó:** scrypt lenyomat saját sóval; legalább 10 karakter. Ismeretlen címnél is lefut az ellenőrzés munkája, hogy a válaszidő ne árulja el, létezik-e a fiók.
- **Munkamenet:** véletlen azonosító `HttpOnly`, `Secure`, `SameSite=Lax` sütiben; az adatbázisban csak a lenyomata van; 30 nap után lejár.
- **Módosító kérések:** egyedi fejléc és JSON tartalomtípus kell hozzájuk, CORS-engedély nincs, így más webhely nem tud a felhasználó nevében írni.
- **Jelszócsere:** a többi eszköz munkamenetét megszünteti. A jelszót kérő műveletek (csere, fióktörlés) próbálkozásai bejelentkezve is korlátozottak.
- **Nyelvi modell:** a kliens csak szándékot és ellenőrzött adatot küld; a prompt a szerveren készül, a válasz hossza szándékonként korlátozott, és a kliens csak a szándéknak megfelelő alakú, ellenőrzött választ kapja vissza. Három napi keret véd: háztartásonként, IP-címenként és az egész szolgáltatásra.
- **Tárolt állapot:** mentés előtt a szerver is ellenőrzi és normalizálja; ismeretlen mező nem kerül az adatbázisba, a jövőbeli időbélyeget a szerver órájához köti, a méretkorlát a tárolt alakra is érvényes.
- **Korlátozás:** a sikertelen belépések cím és IP-cím páronként számítanak, így a találgató kizáródik, a fiók gazdája máshonnan továbbra is beléphet; elosztott találgatás ellen címenkénti plafon is van. A számlálók kulcsai lenyomatok, nem tartalmaznak e-mail címet vagy IP-címet.
- **Számlálókulcsok:** titkos kulcsos lenyomatok (HMAC), így a kulcs nélkül találgatással sem feleltethetők meg címnek.
- **Tartalombiztonsági szabály (CSP):** a webes kiadásban minden szkript külön fájl, a szabály tiltja a beágyazott szkriptet és minden külső forrást. A betűtípusok a saját tárhelyről jönnek.
- **Látogató címe:** a szerver csak a megnevezett, a tárhely által beállított fejlécből fogadja el (`TRUSTED_IP_HEADER`).
- **Fiókváltás egy böngészőben:** a böngészőben tárolt mentés háztartáshoz kötött; kijelentkezéskor, lejárt munkamenetnél és másik háztartásba belépve törlődik, így nem írhatja felül másik háztartás hetét.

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
| `tests/server.test.js` | A szerver memóriabeli PostgreSQL-lel és utánzott modellel: regisztráció, belépés, lejárat, kérésvédelem, korlátozás és kizárás, háztartás és meghívó cseréje, állapot ellenőrzése, modellvégpontok, a három napi keret, a modellválasz ellenőrzése, jelszócsere, fióktörlés. |
| `tests/http.test.js` | A HTTP-illesztő valódi kérésekkel a saját gépen: útvonalak, hibás és túl nagy törzs, a látogató címének megállapítása. |
| `tests/web.test.js` | A webes kliens és a szerver együtt jsdomban: generálás, megosztás a háztartás két tagja között, fiókváltás egy böngészőben, kijelentkezés, jelszócsere, csere, beállítások, elfogyott keret. |
| `tests/postgres.test.js` | A szerver valódi PostgreSQL-en, párhuzamos kérésekkel: létszámkorlát, egyidejű regisztráció, számlálók, napi keret. Csak megadott `TEST_DATABASE_URL` mellett fut (a CI-ban igen); a megadott adatbázist kiüríti. |
| `tests/app.test.js` | Az összeállított alkalmazás jsdomban, utánzott Claude-, Kifli- és megosztott-tár képességekkel: árak, kosár, elavulás, generálás újrakéréssel, csere, visszajelzés és fókusz, sérült mentés, megosztás, beállítások, HTML-befecskendezés elleni védelem. |
| `tests/screenshots.py` | Képernyőképek az alkalmazásról és a bemutatkozó oldalról a `tests/out` mappába (Playwright). |

A tesztek nem hívnak valódi Kifli-, Claude- vagy Anthropic-szolgáltatást, ezért az élő integrációkat nem igazolják. Az adatbázisréteget a CI valódi PostgreSQL-en is futtatja; helyben a tesztek annak memóriabeli utánzatán mennek.

## Ismert korlátok

- Az élő Kifli-integráció csak kézzel, az alkalmazásban próbálható ki.
- A megosztott állapot egyetlen dokumentum; két eszköz egyidejű, ugyanarra a hétre vonatkozó módosításai közül az utolsó marad meg.
- A hétnek nincs naptári dátuma: a napok hétfőtől vasárnapig állnak, a „Ma este” a mai nap szerinti helyet mutatja.
- A tápértékek becslések; az ételképek kategóriánkénti rajzok.
- Az önálló webalkalmazásban nincs elfelejtett-jelszó visszaállítás, e-mail-megerősítés és háztartástag-eltávolítás.
- Az önálló webalkalmazást éles tárhelyen és valódi Anthropic-hívással még senki nem futtatta; az alapértelmezett modellnevek sincsenek éles hívással kipróbálva. Az adatbázisréteg valódi PostgreSQL 16-on tesztelt.

## Jogok

A kód nem nyílt forráskódú: nincs hozzá felhasználási licenc, minden jog fenntartva. A kiszolgált betűtípusok (Bricolage Grotesque, Onest) az SIL Open Font License alatt állnak; a licencszövegük a kiadás `fonts/` mappájába kerül.
- Az önálló webalkalmazásban nincs Kifli-bekötés.
- Az adatkezelési tájékoztató tervezet, kitöltendő részekkel.
