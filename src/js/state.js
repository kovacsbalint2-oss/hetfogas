/* Állapotkezelő: az egyetlen hely, ahol az alkalmazás állapota él és változik.
   Minden betöltött adat a Domain.parseState ellenőrzésén megy át. A mentés a böngészőbe azonnali,
   a megosztott tárba sorba állítva történik, és a hibája látható a felületen. */

const Store = (() => {
  let state = Domain.defaultState();
  let sharedDb = null;
  let lastSeenRemoteAt = 0;
  let startedFromDefault = true; // nincs saját mentés: bármilyen érvényes megosztott állapot jobb az alapnál
  let writeQueue = Promise.resolve();
  const listeners = new Set();
  const sync = { failed: false, replacedByRemote: false };

  function get() {
    return state;
  }

  function syncStatus() {
    return { ...sync };
  }

  function subscribe(listener) {
    listeners.add(listener);
  }

  function notify(reason) {
    for (const listener of listeners) listener(reason);
  }

  // ---------- böngésző ----------

  function readLocal() {
    try {
      return Domain.parseState(JSON.parse(localStorage.getItem(LOCAL_STATE_KEY) || "null"));
    } catch {
      return null; // nincs tároló, vagy sérült a mentés: az alapállapottal indulunk
    }
  }

  function writeLocal() {
    try {
      localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
    } catch {
      // A böngészős mentés kényelmi funkció; hiánya nem akadályozza a használatot.
    }
  }

  // ---------- megosztott tár ----------

  async function readRemote() {
    const snapshot = await sharedDb.doc(SHARED_STATE_PATH).get();
    const data = snapshot && typeof snapshot.data === "function" ? snapshot.data() : snapshot && (snapshot.data || snapshot);
    if (!data || typeof data.json !== "string") return null;
    try {
      return Domain.parseState(JSON.parse(data.json));
    } catch {
      return null; // sérült megosztott mentés: nem vesszük át
    }
  }

  function adoptRemote(remote) {
    state = remote;
    lastSeenRemoteAt = remote.updatedAt;
    writeLocal();
  }

  /* Egy írás a megosztott tárba. Előtte újraolvasunk: ha közben más eszközön új hét készült,
     azt vesszük át, és a saját módosításunkat eldobjuk, hogy ne írjuk felül a másik hetét. */
  async function flushRemote() {
    if (!sharedDb) return;
    try {
      const remote = await readRemote();
      const remoteIsNewer = remote && remote.updatedAt > lastSeenRemoteAt;
      if (remoteIsNewer && remote.week.createdAt !== state.week.createdAt) {
        adoptRemote(remote);
        sync.replacedByRemote = true;
        sync.failed = false;
        notify("remote");
        return;
      }
      const snapshot = state;
      await sharedDb.doc(SHARED_STATE_PATH).set({ json: JSON.stringify(snapshot) });
      lastSeenRemoteAt = Math.max(lastSeenRemoteAt, snapshot.updatedAt);
      if (sync.failed) {
        sync.failed = false;
        notify("sync");
      }
    } catch {
      if (!sync.failed) {
        sync.failed = true;
        notify("sync");
      }
    }
  }

  function queueRemoteWrite() {
    writeQueue = writeQueue.then(flushRemote);
    return writeQueue;
  }

  // ---------- nyilvános műveletek ----------

  /* Az állapot egyetlen módosítási pontja. A `change` függvény helyben módosítja az állapotot. */
  function update(change) {
    change(state);
    state.updatedAt = Date.now();
    sync.replacedByRemote = false;
    writeLocal();
    notify("update");
    return queueRemoteWrite();
  }

  /* Indulás: böngészős mentés, majd a megosztott tár, ha van és újabb. */
  async function boot() {
    const local = readLocal();
    if (local) {
      state = local;
      startedFromDefault = false;
      notify("boot");
    }
    sharedDb = await Capabilities.get("db");
    if (!sharedDb) return;
    await refresh();
    if (state.updatedAt > lastSeenRemoteAt) await queueRemoteWrite();
  }

  /* A megosztott állapot újraolvasása (induláskor és amikor az oldal újra előtérbe kerül). */
  async function refresh() {
    if (!sharedDb) return;
    try {
      const remote = await readRemote();
      const untouchedDefault = startedFromDefault && state.updatedAt === 0;
      if (remote && (remote.updatedAt > state.updatedAt || untouchedDefault)) {
        startedFromDefault = false;
        adoptRemote(remote);
        notify("remote");
      } else if (remote) {
        lastSeenRemoteAt = Math.max(lastSeenRemoteAt, remote.updatedAt);
      }
    } catch {
      sync.failed = true;
      notify("sync");
    }
  }

  return { boot, get, refresh, subscribe, syncStatus, update };
})();

/* A kosártöltés nyoma eszközönként: a Kifli-kosár a néző saját fiókjához tartozik, nem a családi állapothoz. */
const CartMarker = {
  weekId(week) {
    return week.sample ? "sample" : String(week.createdAt);
  },
  read(week) {
    try {
      const marker = JSON.parse(localStorage.getItem(LOCAL_CART_KEY) || "null");
      return marker && marker.week === this.weekId(week) && Number.isFinite(marker.at) ? marker : null;
    } catch {
      return null;
    }
  },
  write(week) {
    try {
      localStorage.setItem(LOCAL_CART_KEY, JSON.stringify({ week: this.weekId(week), at: Date.now() }));
    } catch {
      // Tároló nélkül a duplázás elleni figyelmeztetés csak az oldal újratöltéséig él (lásd Ui.cartFilledAt).
    }
  },
};
