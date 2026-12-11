/* Állapotkezelő: az egyetlen hely, ahol az alkalmazás állapota él és változik.

   Mentés két helyre történik: a böngészőbe azonnal, a családdal megosztott tárba sorba állítva.
   Az egyeztetés alapja a `syncedAt`: annak a megosztott állapotnak az időbélyege, amellyel ez az eszköz
   utoljára szinkronban volt. Ha a megosztott állapot ennél újabb, azt valaki más írta azóta.
   A helyi módosítások időbélyegéhez szándékosan nem hasonlítunk: egy koppintás a tár válasza előtt
   különben "újabbá" tenné a helyi állapotot, és felülírná vele a család hetét. */

const Store = (() => {
  let state = Domain.defaultState();
  let sharedDb = null;
  let syncedAt = 0;
  let firstSyncDone = false;
  let forceNextWrite = false;
  let flushScheduled = false;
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

  function setSyncFailed(failed) {
    if (sync.failed === failed) return;
    sync.failed = failed;
    notify("sync");
  }

  // ---------- böngésző ----------

  function readLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_STATE_KEY) || "null");
      return Domain.parseState(raw) || Domain.recoverState(raw);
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

  function readSyncedAt() {
    try {
      const value = Number(localStorage.getItem(LOCAL_SYNC_KEY));
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch {
      return 0;
    }
  }

  function setSyncedAt(value) {
    syncedAt = value;
    try {
      localStorage.setItem(LOCAL_SYNC_KEY, String(value));
    } catch {
      // Tároló nélkül az érték a munkamenet végéig a memóriában él.
    }
  }

  // ---------- megosztott tár ----------

  /* A megosztott állapot ellenőrzött alakja, vagy null, ha nincs vagy nem érvényes. */
  async function readRemote() {
    const snapshot = await sharedDb.doc(SHARED_STATE_PATH).get();
    const data = snapshot && typeof snapshot.data === "function" ? snapshot.data() : snapshot && (snapshot.data || snapshot);
    if (!data || typeof data.json !== "string") return null;
    try {
      return Domain.parseState(JSON.parse(data.json));
    } catch {
      return null;
    }
  }

  function adoptRemote(remote) {
    state = remote;
    forceNextWrite = false;
    setSyncedAt(remote.updatedAt);
    writeLocal();
  }

  function hasUnsyncedChanges() {
    return state.updatedAt > syncedAt;
  }

  /* Megosztott állapot beolvasása és döntés: átvesszük, vagy a sajátunkat írjuk ki.
     Az első egyeztetésnél a megosztott állapot a mérvadó, ha ez az eszköz még sosem szinkronizált. */
  async function reconcile() {
    const remote = await readRemote();
    const neverSynced = !firstSyncDone && syncedAt === 0;
    firstSyncDone = true;
    if (remote && (remote.updatedAt > syncedAt || neverSynced)) {
      const hadLocalEdits = hasUnsyncedChanges();
      adoptRemote(remote);
      sync.replacedByRemote = hadLocalEdits;
      notify("remote");
      return;
    }
    if (hasUnsyncedChanges()) await writeRemote(remote);
  }

  /* Egy írás a megosztott tárba. Ha közben más eszközön másik hét készült, azt vesszük át,
     kivéve ha itt a felhasználó éppen most kért új hetet: akkor az övé az érvényes. */
  async function writeRemote(knownRemote) {
    const remote = knownRemote === undefined ? await readRemote() : knownRemote;
    const changedElsewhere = remote && remote.updatedAt > syncedAt;
    if (changedElsewhere && remote.week.id !== state.week.id && !forceNextWrite) {
      adoptRemote(remote);
      sync.replacedByRemote = true;
      notify("remote");
      return;
    }
    // Az állapotot és az időbélyegét az írás előtt rögzítjük: ha írás közben újabb módosítás történik,
    // az nem számíthat kiírtnak, különben sosem kerülne a megosztott tárba.
    const writtenAt = state.updatedAt;
    const payload = JSON.stringify(state);
    await sharedDb.doc(SHARED_STATE_PATH).set({ json: payload });
    forceNextWrite = false;
    setSyncedAt(writtenAt);
    if (hasUnsyncedChanges()) scheduleSync();
  }

  /* Sorba állított művelet a megosztott tárral; a hibája látszik a felületen, a siker törli a jelzést. */
  function enqueue(task) {
    writeQueue = writeQueue.then(async () => {
      try {
        await task();
        setSyncFailed(false);
      } catch {
        setSyncFailed(true);
      }
    });
    return writeQueue;
  }

  /* Egyeztetés ütemezése módosítás után. Több gyors módosítás egyetlen írássá olvad össze.
     Ha az első beolvasás még nem sikerült, előbb azt pótoljuk, hogy ne írjunk vakon a megosztott hétre. */
  function scheduleSync() {
    if (!sharedDb || flushScheduled) return writeQueue;
    flushScheduled = true;
    return enqueue(() => {
      flushScheduled = false;
      if (!firstSyncDone) return reconcile();
      return hasUnsyncedChanges() ? writeRemote() : undefined;
    });
  }

  // ---------- nyilvános műveletek ----------

  /* Az állapot egyetlen módosítási pontja. A `change` függvény helyben módosítja az állapotot.
     `replacesWeek`: a felhasználó új hetet kért, ez a hét elsőbbséget élvez egy másik eszköz hetével szemben. */
  function update(change, { replacesWeek = false } = {}) {
    change(state);
    state.updatedAt = Date.now();
    if (replacesWeek) forceNextWrite = true;
    sync.replacedByRemote = false;
    writeLocal();
    notify("update");
    return scheduleSync();
  }

  /* Indulás: böngészős mentés azonnal, a megosztott tár akkor, amikor a futtatókörnyezet válaszol. */
  async function boot() {
    syncedAt = readSyncedAt();
    const local = readLocal();
    if (local) {
      state = local;
      notify("boot");
    }
    sharedDb = await Capabilities.get("db");
    if (!sharedDb) return;
    await enqueue(reconcile);
  }

  /* Újraegyeztetés, amikor az oldal újra előtérbe kerül. Egy korábbi sikertelen írást is pótol. */
  function refresh() {
    if (!sharedDb) return writeQueue;
    return enqueue(reconcile);
  }

  return { boot, get, refresh, subscribe, syncStatus, update };
})();

/* A kosártöltés nyoma eszközönként: a Kifli-kosár a néző saját fiókjához tartozik, nem a családi állapothoz. */
const CartMarker = {
  read(week) {
    try {
      const marker = JSON.parse(localStorage.getItem(LOCAL_CART_KEY) || "null");
      return marker && marker.week === week.id && Number.isFinite(marker.at) ? marker : null;
    } catch {
      return null;
    }
  },
  write(week) {
    try {
      localStorage.setItem(LOCAL_CART_KEY, JSON.stringify({ week: week.id, at: Date.now() }));
    } catch {
      // Tároló nélkül a figyelmeztetés az oldal újratöltéséig él (Ui.filledWeekId).
    }
  },
};
