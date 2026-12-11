# Élesítés

Az önálló Hétfogás három szolgáltatásra épül. Mindháromhoz saját fiók kell; a kód a repóban van.

| Szolgáltatás | Mire kell | Költség |
| --- | --- | --- |
| PostgreSQL adatbázis (például Neon) | Fiókok, háztartások, heti menük | Van ingyenes szint |
| Anthropic API | Menügenerálás, csere, főzési útmutató, tápérték | Használat alapú, nincs ingyenes szint |
| Tárhely (például Vercel) | A statikus oldalak és az `/api` függvény | Van ingyenes szint |

Az ingyenes szintek feltételei változnak: élesítés előtt nézd meg az aktuális korlátokat a szolgáltatók oldalán.

## 1. Adatbázis

1. Hozz létre egy PostgreSQL adatbázist.
2. Futtasd le rajta a `db/schema.sql` fájlt (a szolgáltató SQL-szerkesztőjében, vagy `psql "$DATABASE_URL" -f db/schema.sql`).
3. Másold ki a kapcsolati címet (`postgresql://…`). Kiszolgáló nélküli tárhelyhez a „pooled” címet használd.

## 2. Anthropic API-kulcs

1. Hozz létre kulcsot az Anthropic Console-ban.
2. Állíts be havi költési limitet. Egy új hét egy nagyobb modellhívás (szabálysértésnél kettő), a csere, az útmutató és a tápérték kisebbek.

## 3. Tárhely

1. Importáld a GitHub-repót a tárhelyszolgáltatónál. A `vercel.json` megadja a build parancsot (`npm run build`), a kimeneti mappát (`public`) és az `/api` átirányítását.
2. Állítsd be a környezeti változókat:

| Változó | Kötelező | Jelentés |
| --- | --- | --- |
| `DATABASE_URL` | igen | Az adatbázis kapcsolati címe |
| `ANTHROPIC_API_KEY` | igen | Az Anthropic API-kulcs |
| `ANTHROPIC_MODEL` | nem | A fő modell (alapérték: `claude-sonnet-5-5`) |
| `ANTHROPIC_MODEL_QUICK` | nem | A rövid kérések modellje (alapérték: `claude-haiku-5-5`) |
| `AI_DAILY_LIMIT` | nem | Napi modellhívás háztartásonként (alapérték: 40) |
| `AI_GLOBAL_DAILY_LIMIT` | nem | Napi generálás az egész szolgáltatásra (alapérték: 2000). Ez a költségplafon, akárhány fiók van. Egy új hét egy generálásnak számít, de két modellhívás (reggelik és vacsorák külön). |
| `COUNTER_SECRET` | nem | A korlátozások számlálókulcsainak titkos kulcsa. Ha nincs megadva, az adatbázis címéből származik. |
| `TRUSTED_IP_HEADER` | nem | Melyik fejlécből vegye a szerver a látogató IP-címét (alapérték: `x-forwarded-for`, ez a Vercelen megbízható). Más tárhelyen azt a fejlécet add meg, amelyet a szolgáltató maga állít be; ha nincs ilyen, állítsd üresre. |

3. Telepítsd. A kulcsokat soha ne tedd a repóba vagy a kliens kódjába.

## 4. Ellenőrzés élesítés után

- Regisztrálj, és kérj egy új hetet. Ha időtúllépést kapsz, a tárhely függvényeinek időkorlátja rövidebb, mint a generálás: a `vercel.json` 60 másodpercet kér, de a csomagod ennél kevesebbet is engedhet.
- Egy második böngészőben regisztrálj a meghívókóddal, és nézd meg, hogy ugyanazt a hetet látod-e.
- Nézd meg, hogy a `/api/state` kijelentkezve 401-et ad.

## 5. Mielőtt nyilvánosan meghirdeted

- **Adatkezelési tájékoztató:** a `src/pages/adatkezeles.html` tervezet. Töltsd ki a sárgával jelölt részeket, és nézesse át jogásszal.
- **Elfelejtett jelszó:** nincs visszaállítás, mert az e-mail-küldéshez külön szolgáltatás kell. Nyilvános terméknél ezt pótolni kell.
- **E-mail cím megerősítése:** nincs; bárki regisztrálhat bármilyen címmel.
- **Háztartástag eltávolítása:** nincs. Új meghívókód kérésével a régi kód érvénytelenné válik, de aki már csatlakozott, az a háztartásban marad, amíg a saját fiókját nem törli.
- **Költségkorlát:** három keret véd: háztartásonként, IP-címenként és az egész szolgáltatásra (`AI_GLOBAL_DAILY_LIMIT`). Az Anthropic-fiók költési limitjét ettől függetlenül állítsd be, az a végső védelem.
- **Modellnevek:** az alapértelmezett modellneveket éles hívással nem próbáltuk ki. Ha az első generálás hibát ad, a tárhely naplójában látszik az ok; a modellnév a környezeti változókkal cserélhető.
- **Összkeret kimerítése:** e-mail-megerősítés nélkül valaki sok fiókkal és több IP-címről elhasználhatja a napi összkeretet, és aznap senki nem tud generálni. Ez a költségplafon ára; az e-mail-megerősítés enyhíti.
- **Kifli:** a kosártöltés az önálló alkalmazásban nincs bekötve. A `node scripts/kifli-probe.js` megmutatja, hogy a Kifli szervere enged-e saját alkalmazást regisztrálni.

## Helyi futtatás

```
npm install
npm run dev
```

A fejlesztői szerver memóriabeli adatbázissal indul a `http://localhost:3000` címen. `ANTHROPIC_API_KEY` nélkül utánzott modell válaszol, így a kipróbálás nem kerül pénzbe.
