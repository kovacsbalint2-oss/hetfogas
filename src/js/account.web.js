/* Fiók és háztartás a beállítások alján (csak az önálló webalkalmazásban). */

const Account = (() => {
  const MESSAGES = {
    "wrong-password": "Hibás jelszó.",
    "bad-password": "Az új jelszó legalább 10 karakter legyen.",
    "rate-limited": "Túl sok próbálkozás. Várj negyed órát, és próbáld újra.",
  };

  function showStatus(text) {
    byId("account-status").hidden = !text;
    byId("account-status").textContent = text;
  }

  function showError(error) {
    const appError = toAppError(error, ERROR.OFFLINE);
    showStatus(MESSAGES[appError.code] || describeError(appError));
  }

  function render(me) {
    byId("account").hidden = false;
    byId("account-email").textContent = "Bejelentkezve: " + me.email;
    byId("account-members").textContent = "A háztartás tagjai: " + me.household.memberEmails.join(", ");
    byId("account-invite").replaceChildren("Meghívókód a párodnak: ", h("code", {}, me.household.inviteCode));
    byId("account-quota").textContent = `Mai generálások: ${me.quota.used} / ${me.quota.limit}`;
  }

  async function load() {
    try {
      render(await Api.get("/me"));
    } catch (error) {
      showError(error);
    }
  }

  async function logout() {
    try {
      await Api.post("/auth/logout");
    } finally {
      Platform.clearLocalData();
      window.location.assign(LOGIN_PATH);
    }
  }

  async function rotateInvite() {
    try {
      await Api.post("/household/invite");
      await load();
      showStatus("Új meghívókód készült. A régi már nem érvényes.");
    } catch (error) {
      showError(error);
    }
  }

  async function changePassword() {
    try {
      await Api.post("/account/password", { currentPassword: byId("current-password").value, newPassword: byId("new-password").value });
      byId("current-password").value = byId("new-password").value = "";
      byId("password-form").hidden = true;
      showStatus("A jelszavad megváltozott. A többi eszközödön újra be kell lépned.");
    } catch (error) {
      showError(error);
    }
  }

  async function deleteAccount() {
    try {
      await Api.delete("/account", { password: byId("delete-password").value });
      Platform.clearLocalData();
      window.location.assign("/");
    } catch (error) {
      showError(error);
    }
  }

  function reveal(formId, focusId) {
    return () => {
      byId(formId).hidden = false;
      byId(focusId).focus();
    };
  }

  function start() {
    byId("logout").addEventListener("click", logout);
    byId("rotate-invite").addEventListener("click", rotateInvite);
    byId("change-password").addEventListener("click", reveal("password-form", "current-password"));
    byId("password-save").addEventListener("click", changePassword);
    byId("delete-account").addEventListener("click", reveal("delete-confirm", "delete-password"));
    byId("delete-confirm-button").addEventListener("click", deleteAccount);
    // A beállítások megnyitásakor frissítjük a fiókadatokat (például a mai generálások számát).
    document.querySelector('.tabs button[data-view="set"]').addEventListener("click", load);
    load();
  }

  return { load, start };
})();

Account.start();
