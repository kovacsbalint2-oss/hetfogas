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

3. Telepítsd. A kulcsokat soha ne tedd a repóba vagy a kliens kódjába.

## 4. Ellenőrzés élesítés után

- Regisztrálj, és kérj egy új hetet. Ha időtúllépést kapsz, a tárhely függvényeinek időkorlátja rövidebb, mint a generálás: a `vercel.json` 60 másodpercet kér, de a csomagod ennél kevesebbet is engedhet.
- Egy második böngészőben regisztrálj a meghívókóddal, és nézd meg, hogy ugyanazt a hetet látod-e.
- Nézd meg, hogy a `/api/state` kijelentkezve 401-et ad.

## 5. Mielőtt nyilvánosan meghirdeted

- **Adatkezelési tájékoztató:** a `src/pages/adatkezeles.html` tervezet. Töltsd ki a sárgával jelölt részeket, és nézesse át jogásszal.
- **Elfelejtett jelszó:** nincs visszaállítás, mert az e-mail-küldéshez külön szolgáltatás kell. Nyilvános terméknél ezt pótolni kell.
- **E-mail cím megerősítése:** nincs; bárki regisztrálhat bármilyen címmel.
- **Költségkorlát:** a napi keret háztartásonként véd, de sok regisztrált háztartás együtt még így is sokba kerülhet. Az Anthropic-fiók költési limitje a végső védelem.
- **Kifli:** a kosártöltés az önálló alkalmazásban nincs bekötve. A `node scripts/kifli-probe.js` megmutatja, hogy a Kifli szervere enged-e saját alkalmazást regisztrálni.

## Helyi futtatás

```
npm install
npm run dev
```

A fejlesztői szerver memóriabeli adatbázissal indul a `http://localhost:3000` címen. `ANTHROPIC_API_KEY` nélkül utánzott modell válaszol, így a kipróbálás nem kerül pénzbe.
