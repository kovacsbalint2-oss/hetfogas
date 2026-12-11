/* Adatelérés PostgreSQL-ben. Az egyetlen hely, ahol SQL van. A `pool` egy pg-kompatibilis kapcsolatkészlet
   (élesben a `pg` csomagé, tesztben és helyi futtatásnál a pg-mem memóriabeli adatbázisáé). */

const crypto = require("node:crypto");

const MAX_HOUSEHOLD_MEMBERS = 6;

class RepoError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function createRepo(pool) {
  async function inTransaction(work) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      client.release();
      return result;
    } catch (error) {
      // Ha a visszagörgetés is hibázik, a kapcsolat használhatatlan: nem adjuk vissza a készletbe, és az eredeti hibát dobjuk tovább.
      const rollbackFailed = await client.query("ROLLBACK").then(
        () => false,
        () => true
      );
      client.release(rollbackFailed ? error : undefined);
      throw error;
    }
  }

  const toUser = (row) => (row ? { id: row.id, email: row.email, passwordHash: row.password_hash, householdId: row.household_id } : null);

  /* Új felhasználó. Meghívókóddal meglévő háztartáshoz csatlakozik, anélkül újat kap.
     Hibák: "email-taken", "bad-invite", "household-full". */
  function createUser({ email, passwordHash, inviteCode, newInviteCode, now }) {
    return inTransaction(async (client) => {
      const existing = await client.query("SELECT 1 FROM users WHERE email = $1", [email]);
      if (existing.rows.length) throw new RepoError("email-taken");

      let householdId;
      if (inviteCode) {
        // A háztartás sorát zároljuk, hogy két egyidejű csatlakozás ne léphesse túl a létszámkorlátot.
        const household = await client.query("SELECT id FROM households WHERE invite_code = $1 FOR UPDATE", [inviteCode]);
        if (!household.rows.length) throw new RepoError("bad-invite");
        householdId = household.rows[0].id;
        const members = await client.query("SELECT count(*) AS n FROM users WHERE household_id = $1", [householdId]);
        if (Number(members.rows[0].n) >= MAX_HOUSEHOLD_MEMBERS) throw new RepoError("household-full");
      } else {
        householdId = crypto.randomUUID();
        await client.query("INSERT INTO households (id, invite_code, created_at) VALUES ($1, $2, $3)", [householdId, newInviteCode, now]);
      }

      const id = crypto.randomUUID();
      try {
        await client.query(
          "INSERT INTO users (id, email, password_hash, household_id, privacy_accepted_at, created_at) VALUES ($1, $2, $3, $4, $5, $5)",
          [id, email, passwordHash, householdId, now]
        );
      } catch (error) {
        if (error && error.code === "23505") throw new RepoError("email-taken"); // egyidejű regisztráció ugyanazzal a címmel
        throw error;
      }
      return { id, email, passwordHash, householdId };
    });
  }

  async function findUserByEmail(email) {
    return toUser((await pool.query("SELECT * FROM users WHERE email = $1", [email])).rows[0]);
  }

  async function createSession({ userId, tokenHash, expiresAt }) {
    await pool.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [tokenHash, userId, expiresAt]);
  }

  /* A munkamenethez tartozó felhasználó, vagy null, ha nincs ilyen vagy lejárt. */
  async function findUserBySession(tokenHash, now) {
    const result = await pool.query(
      "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > $2",
      [tokenHash, now]
    );
    return toUser(result.rows[0]);
  }

  async function deleteSession(tokenHash) {
    await pool.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
  }

  async function getHousehold(householdId) {
    const household = (await pool.query("SELECT invite_code, state_json FROM households WHERE id = $1", [householdId])).rows[0];
    if (!household) return null;
    const members = await pool.query("SELECT email FROM users WHERE household_id = $1 ORDER BY created_at, email", [householdId]);
    return { id: householdId, inviteCode: household.invite_code, stateJson: household.state_json, memberEmails: members.rows.map((row) => row.email) };
  }

  async function setInviteCode(householdId, inviteCode) {
    await pool.query("UPDATE households SET invite_code = $1 WHERE id = $2", [inviteCode, householdId]);
  }

  /* Új jelszó beállítása; a megadott munkameneten kívül a felhasználó minden más munkamenete megszűnik. */
  function changePassword(userId, passwordHash, keepTokenHash) {
    return inTransaction(async (client) => {
      await client.query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, userId]);
      await client.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [userId, keepTokenHash]);
    });
  }

  async function saveState(householdId, stateJson, now) {
    await pool.query("UPDATE households SET state_json = $1, state_updated_at = $2 WHERE id = $3", [stateJson, now, householdId]);
  }

  /* Számláló növelése egy időablakban; a növelés utáni értéket adja vissza. Egyetlen utasítás, ezért párhuzamos kéréseknél is pontos. */
  async function incrementCounter(key, expiresAt) {
    const result = await pool.query(
      "INSERT INTO usage_counters (key, count, expires_at) VALUES ($1, 1, $2) ON CONFLICT (key) DO UPDATE SET count = usage_counters.count + 1 RETURNING count",
      [key, expiresAt]
    );
    return Number(result.rows[0].count);
  }

  async function readCounter(key) {
    const row = (await pool.query("SELECT count FROM usage_counters WHERE key = $1", [key])).rows[0];
    return row ? Number(row.count) : 0;
  }

  async function deleteExpired(now) {
    await pool.query("DELETE FROM sessions WHERE expires_at <= $1", [now]);
    await pool.query("DELETE FROM usage_counters WHERE expires_at <= $1", [now]);
  }

  /* Fiók törlése. Ha a háztartásnak nem marad tagja, a háztartás és az állapota is törlődik. */
  function deleteUser(user) {
    return inTransaction(async (client) => {
      await client.query("DELETE FROM sessions WHERE user_id = $1", [user.id]);
      await client.query("DELETE FROM users WHERE id = $1", [user.id]);
      const remaining = await client.query("SELECT count(*) AS n FROM users WHERE household_id = $1", [user.householdId]);
      if (Number(remaining.rows[0].n) === 0) await client.query("DELETE FROM households WHERE id = $1", [user.householdId]);
    });
  }

  return { changePassword, setInviteCode, createSession, createUser, deleteExpired, deleteSession, deleteUser, findUserByEmail, findUserBySession, getHousehold, incrementCounter, readCounter, saveState };
}

module.exports = { MAX_HOUSEHOLD_MEMBERS, RepoError, createRepo };
