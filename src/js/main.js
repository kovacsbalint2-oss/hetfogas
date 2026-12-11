/* Indulás: események bekötése, első rajzolás, állapot betöltése. */

const MESSAGE_VISIBLE_MS = 3000;
const COPY_LABEL = "Lista másolása";

function flashText(element, text, restoreText) {
  element.textContent = text;
  setTimeout(() => {
    element.textContent = restoreText;
  }, MESSAGE_VISIBLE_MS);
}

function bindEvents() {
  byId("gen").addEventListener("click", Actions.generateWeek);
  byId("price").addEventListener("click", Actions.checkPrices);
  byId("price2").addEventListener("click", Actions.checkPrices);
  byId("cart").addEventListener("click", Actions.fillCart);

  byId("copy").addEventListener("click", (event) => {
    Actions.copyShoppingList().then(
      () => flashText(event.target, "Kimásolva", COPY_LABEL),
      () => flashText(event.target, "A másolás nem sikerült", COPY_LABEL)
    );
  });

  byId("save").addEventListener("click", () => {
    Actions.saveSettings(Views.readSettingsForm());
    Views.fillSettingsForm();
    flashText(byId("saved"), "Elmentve. A következő új hét már ezek szerint készül.", "");
  });

  for (const button of document.querySelectorAll(".tabs button")) {
    button.addEventListener("click", () => Views.showView(button.dataset.view));
  }

  // Kattintás a lap melletti sötét háttérre: bezárás.
  byId("dlg").addEventListener("click", (event) => {
    if (event.target === byId("dlg")) byId("dlg").close();
  });

  // Amikor az oldal újra előtérbe kerül, megnézzük, változott-e a megosztott állapot.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") Store.refresh();
  });
}

function start() {
  Store.subscribe((reason) => {
    Views.renderAll();
    if (reason === "remote" || reason === "boot") {
      Views.fillSettingsForm();
      Actions.ensureNutrition();
    }
  });
  bindEvents();
  Views.showView(Ui.view);
  Views.renderAll();
  // Előbb a környezet azonosítja a felhasználót (a weben: kié a böngészős mentés), csak utána töltünk be állapotot.
  // A megosztott tár válaszára nem várunk: a böngészős mentés azonnal látszik.
  Platform.ready()
    .then(() => {
      Store.boot();
      Actions.ensureNutrition();
    })
    .catch(() => {
      // A weben ilyenkor a platform már a belépő oldalra irányított, vagy a szerver nem érhető el: marad a mintahét.
    });
}

/* A tesztek ezen keresztül érik el a tiszta logikát és az állapotot. */
window.__hetfogas = { Domain, Store, Actions, Ui };

start();
