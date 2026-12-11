/* Állandók: minden szabály és határérték egy helyen. */

const MAX_MINUTES = 20;

const WEEK_RULES = {
  minFishDinners: 2,
  minLegumeDinners: 2,
  maxRedMeatDinners: 2,
  maxProcessedDinners: 1,
};

const CATEGORY = {
  FISH: "hal",
  LEGUME: "huvelyes",
  RED_MEAT: "voroshus",
  POULTRY: "szarnyas",
  EGG: "tojas",
  DAIRY: "tejtermek",
  GRAIN: "gabona",
  VEGETARIAN: "vega",
  PROCESSED: "feldolgozott",
};
const CATEGORIES = Object.values(CATEGORY);

const PLATE_BY_CATEGORY = new Map([
  [CATEGORY.FISH, "salmon"],
  [CATEGORY.LEGUME, "curry"],
  [CATEGORY.RED_MEAT, "tortilla"],
  [CATEGORY.PROCESSED, "tortilla"],
  [CATEGORY.POULTRY, "chicken"],
  [CATEGORY.EGG, "egg"],
  [CATEGORY.DAIRY, "yogurt"],
  [CATEGORY.GRAIN, "oats"],
  [CATEGORY.VEGETARIAN, "salad"],
]);
const DEFAULT_PLATE = "salad";

const SLOTS = ["breakfast", "dinner"];
const SLOT_LABEL = { breakfast: "Reggeli", dinner: "Vacsora" };
const DAY_NAMES = ["Hétfő", "Kedd", "Szerda", "Csütörtök", "Péntek", "Szombat", "Vasárnap"];
const DAYS_IN_WEEK = 7;
const SAMPLE_WEEK_ID = "sample";

const FEEDBACK = { LIKED: "ok", REJECTED: "no" };

const UNITS = ["g", "ml", "db", "ek", "tk", "csomó", "szelet", "gerezd", "fej"];

/* Felső határok a nem megbízható (generált vagy mentett) adatok ellenőrzéséhez. */
const LIMITS = {
  mealMinutes: 180,
  ingredientQuantity: 20000,
  ingredientsPerMeal: 30,
  kcal: 3000,
  nutrientGrams: 500,
  adults: 6,
  budget: 10000000,
  nameLength: 160,
  textLength: 600,
  steps: 12,
  storedNames: 500,
  checkedItems: 500,
  pricedItems: 300,
  signatureLength: 20000,
};

const DEFAULT_SETTINGS = {
  adults: 2,
  kids: "2, 5",
  ban: "",
  tools: "tűzhely, sütő, botmixer",
  pantry: "olívaolaj, só, bors, fahéj, méz, vaj, fokhagyma",
  budget: 45000,
};

/* Kifli-hívások kötegmérete és a kosárba tehető csomagszám határai. */
const KIFLI_SERVER = "Kifli";
const KIFLI_HOST = "kifli.hu";
const SEARCH_BATCH_SIZE = 4;
const PRODUCT_CHOICE_BATCH_SIZE = 14;
const MAX_PACKS = 20;
const MIN_PACK_FRACTION = 0.02;
const RETRY_DELAY_MS = 1500;
const MAX_RETRY_DELAY_MS = 8000;

/* Ennyi korábbi visszajelzés kerül a generáló promptba. */
const LIKED_NAMES_IN_PROMPT = 12;
const REJECTED_NAMES_IN_PROMPT = 40;

const STATE_VERSION = 2;
const LOCAL_STATE_KEY = "menu-state";
const LOCAL_CART_KEY = "hetfogas-carted";
const LOCAL_SYNC_KEY = "hetfogas-synced-at";
const LOCAL_OWNER_KEY = "hetfogas-owner";
/* Minden, amit az alkalmazás a böngészőben tárol. Fiókváltáskor és kijelentkezéskor ezek törlődnek. */
const LOCAL_KEYS = [LOCAL_STATE_KEY, LOCAL_CART_KEY, LOCAL_SYNC_KEY, LOCAL_OWNER_KEY];
const SHARED_STATE_PATH = "app/state";
