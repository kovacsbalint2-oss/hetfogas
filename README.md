# Hétfogás

Családi heti menütervező: hét reggeli és hét vacsora, mindegyik legfeljebb 20 perc, a hozzávalók pedig a Kifli-kosárba kerülnek.

## Mi van a repóban

| Mappa | Tartalom |
| --- | --- |
| `app/index.html` | Az alkalmazás prototípusa egyetlen HTML-fájlban. |
| `landing/index.html` | A bemutatkozó (marketing) oldal. Önállóan, bármilyen statikus tárhelyről működik. |

## Az alkalmazás prototípusa

Az `app/index.html` Claude-artifactként fut. A következő funkciók a Claude futtatókörnyezetére (`window.claude`) épülnek, ezért böngészőben megnyitva nem működnek:

- heti menü generálása és étel cseréje (`sample`),
- részletes főzési útmutató és tápértékbecslés (`sample`),
- Kifli-árak lekérése és kosártöltés a felhasználó saját Kifli-csatlakozóján át (`mcp`, eszközök: `batch_search_products`, `add_items_to_cart`, `get_checkout_link`),
- megosztott állapot a családtagok között (`db`).

Claude nélkül a mintahét, a hozzávalók, a rövid elkészítési lépések, a bevásárlólista és a beállítások érhetők el; az állapot a böngésző `localStorage`-ében marad.

## Tesztek

| Fájl | Mit csinál |
| --- | --- |
| `tests/app.test.js` | Füstteszt szimulált böngészőben (jsdom). A Claude- és a Kifli-hívásokat utánzatok helyettesítik. Ellenőrzi a mintahetet, a heti szabályokat, az árlekérést, a bevásárlólistát, a kosártöltést, az Elkészítés nézetet és a visszajelzést. |
| `tests/screenshots.py` | Képernyőképeket készít az alkalmazásról és a bemutatkozó oldalról a `tests/out` mappába (Playwright). |

```
npm install
npm test
```

A teszt nem hív valódi Kifli- vagy Claude-szolgáltatást, ezért azt nem igazolja, hogy az élő integráció működik.

## Állapot

- A Kifli-integráció a Kifli hivatalos MCP szerverére (`mcp.kifli.hu`) épül. A rendelést az alkalmazás nem adja le: a kosarat tölti, az időpont és a fizetés a Kiflin marad.
- A tápértékek becslések a hozzávalók alapján.
- Az ételképek rajzok, kategóriánként egy; fényképek nincsenek.
- A bemutatkozó oldalon az e-mail cím helyén helykitöltő áll.

## Következő lépés

Önálló webalkalmazás (Next.js, PostgreSQL, Anthropic API), saját belépéssel és saját Kifli-kapcsolattal, hogy Claude-előfizetés nélkül is használható legyen.
