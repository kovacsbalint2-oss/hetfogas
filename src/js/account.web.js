/* Fiók és háztartás a beállítások alján (csak az önálló webalkalmazásban). */

const Account = (() => {
  function showStatus(text) {
    byId("account-status").hidden = !text;
    byId("account-status").textContent = text;
  }

  function render(me) {
    byId("account").hidden = false;
    byId("account-email").textContent = "Bejelentkezve: " + me.email;
    byId("account-invite").replaceChildren(
      `A háztartás tagjai: ${me.household.members}. Meghívókód a párodnak: `,
      h("code", {}, me.household.inviteCode)
    );
    byId("account-quota").textContent = `Mai generálások: ${me.quota.used} / ${me.quota.limit}`;
  }

  async function load() {
    try {
      render(await Api.get("/me"));
    } catch (error) {
      showStatus(describeError(toAppError(error, ERROR.OFFLINE)));
    }
  }

  async function logout() {
    try {
      await Api.post("/auth/logout");
    } finally {
      window.location.assign(LOGIN_PATH);
    }
  }

  async function deleteAccount() {
    try {
      await Api.delete("/account", { password: byId("delete-password").value });
      window.location.assign("/");
    } catch (error) {
      showStatus(error instanceof AppError && error.code === "wrong-password" ? "Hibás jelszó." : describeError(toAppError(error, ERROR.OFFLINE)));
    }
  }

  function start() {
    byId("logout").addEventListener("click", logout);
    byId("delete-account").addEventListener("click", () => {
      byId("delete-confirm").hidden = false;
      byId("delete-password").focus();
    });
    byId("delete-confirm-button").addEventListener("click", deleteAccount);
    // A beállítások megnyitásakor frissítjük a fiókadatokat (például a mai generálások számát).
    document.querySelector('.tabs button[data-view="set"]').addEventListener("click", load);
    load();
  }

  return { load, start };
})();

Account.start();
