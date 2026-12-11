/* Utánzott nyelvi modell helyi futtatáshoz és tesztekhez: a prompt fajtája alapján érvényes, előre megírt választ ad. */

const { Domain } = require("./shared.js");

function createFakeLlm() {
  const calls = [];
  let weekNumber = 0;

  function week() {
    weekNumber += 1;
    const days = JSON.parse(JSON.stringify(Domain.defaultState().week.days));
    for (const day of days) {
      day.breakfast.name = `${day.breakfast.name} (${weekNumber}. változat)`;
      day.dinner.name = `${day.dinner.name} (${weekNumber}. változat)`;
    }
    return { days };
  }

  function answer(prompt) {
    if (prompt.includes("heti étrendet")) return week();
    if (prompt.includes("Javasolj egy másik ételt")) {
      const meal = JSON.parse(JSON.stringify(Domain.defaultState().week.days[2].dinner));
      return { ...meal, name: "Csereétel " + (calls.length + 1) };
    }
    if (prompt.includes("Magyarázd el lépésről lépésre")) {
      return { steps: [{ task: "Készítsd elő a hozzávalókat.", how: "Mérj ki mindent, és vágd fel a zöldségeket.", minutes: 5, doneWhen: "minden kéznél van", kidNote: "" }, { task: "Főzd készre.", how: "Közepes lángon, időnként megkeverve.", minutes: 12, doneWhen: "átmelegedett és megpuhult", kidNote: "" }] };
    }
    if (prompt.includes("elkészítési lépéseit")) return { steps: ["Készítsd elő a hozzávalókat.", "Főzd készre."] };
    if (prompt.includes("tápértékét")) {
      const meals = JSON.parse(prompt.split("Ételek: ")[1].split("\n")[0]);
      return meals.map((meal) => ({ index: meal.index, kcal: 420, protein: 22, carbs: 45, fat: 14, fibre: 6 }));
    }
    return {};
  }

  return {
    calls,
    askJson: async (prompt, { tier = "default", maxTokens } = {}) => {
      calls.push({ prompt, tier, maxTokens });
      return answer(prompt);
    },
  };
}

module.exports = { createFakeLlm };
