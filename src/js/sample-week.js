/* A mintahét, amivel az alkalmazás indul. Adat, nem logika. */
const SAMPLE_WEEK_DATA = {
  "sample": true,
  "createdAt": 0,
  "days": [
    {
      "breakfast": {
        "name": "Zabkása banánnal és darált dióval",
        "minutes": 10,
        "category": "gabona",
        "why": "Lassan felszívódó szénhidrát és rost, délig eltelít.",
        "kidNote": "A diót darálva add, a banánt karikázd fel.",
        "ingredients": [
          {
            "name": "zabpehely",
            "quantity": 160,
            "unit": "g"
          },
          {
            "name": "tej",
            "quantity": 600,
            "unit": "ml"
          },
          {
            "name": "banán",
            "quantity": 2,
            "unit": "db"
          },
          {
            "name": "darált dió",
            "quantity": 40,
            "unit": "g"
          },
          {
            "name": "fahéj",
            "quantity": 1,
            "unit": "tk"
          }
        ],
        "nutrition": {
          "kcal": 430,
          "protein": 16,
          "carbs": 58,
          "fat": 15,
          "fibre": 7
        },
        "steps": [
          "A zabpelyhet a tejjel 5 percig főzd, közben kevergesd.",
          "Vedd le a tűzről, 2 percig hagyd állni.",
          "Tálald banánkarikával, darált dióval és fahéjjal."
        ]
      },
      "dinner": {
        "name": "Lazac tepsiben brokkolival és édesburgonyával",
        "minutes": 20,
        "category": "hal",
        "why": "Omega-3 zsírsav a halból, rost és vitamin a zöldségből, egy tepsin.",
        "kidNote": "A lazacot villával szedd szét, és nézd át, hogy nincs-e benne szálka.",
        "ingredients": [
          {
            "name": "lazacfilé",
            "quantity": 500,
            "unit": "g"
          },
          {
            "name": "brokkoli",
            "quantity": 400,
            "unit": "g"
          },
          {
            "name": "édesburgonya",
            "quantity": 500,
            "unit": "g"
          },
          {
            "name": "olívaolaj",
            "quantity": 2,
            "unit": "ek"
          },
          {
            "name": "citrom",
            "quantity": 1,
            "unit": "db"
          }
        ],
        "nutrition": {
          "kcal": 520,
          "protein": 34,
          "carbs": 38,
          "fat": 25,
          "fibre": 7
        },
        "steps": [
          "Melegítsd elő a sütőt 220 fokra. Az édesburgonyát vágd 1 cm-es kockákra, a brokkolit rózsáira.",
          "A zöldséget olajjal és kevés sóval forgasd össze a tepsin, süsd 8 percig.",
          "Tedd mellé a lazacot, süsd további 10 percig.",
          "Tálalás előtt csepegtess rá citromot."
        ]
      }
    },
    {
      "breakfast": {
        "name": "Görög joghurt bogyós gyümölccsel és zabpehellyel",
        "minutes": 5,
        "category": "tejtermek",
        "why": "Sok fehérje, hozzáadott cukor nélkül.",
        "kidNote": "Az áfonyát a kisebbnek vágd félbe.",
        "ingredients": [
          {
            "name": "görög joghurt",
            "quantity": 600,
            "unit": "g"
          },
          {
            "name": "fagyasztott bogyós gyümölcs",
            "quantity": 250,
            "unit": "g"
          },
          {
            "name": "zabpehely",
            "quantity": 80,
            "unit": "g"
          },
          {
            "name": "méz",
            "quantity": 2,
            "unit": "tk"
          }
        ],
        "nutrition": {
          "kcal": 330,
          "protein": 20,
          "carbs": 32,
          "fat": 13,
          "fibre": 5
        },
        "steps": [
          "A gyümölcsöt előző este tedd a hűtőbe kiolvadni, vagy 1 percig melegítsd.",
          "Adagold a joghurtot tálkákba, szórd rá a zabpelyhet és a gyümölcsöt.",
          "A felnőtteknek és az 5 évesnek csorgass rá kevés mézet."
        ]
      },
      "dinner": {
        "name": "Vöröslencsés paradicsomos tészta",
        "minutes": 20,
        "category": "huvelyes",
        "why": "A lencse növényi fehérjét és vasat ad, a szószban észrevétlen.",
        "kidNote": "A szószt botmixerrel simára turmixolhatod.",
        "ingredients": [
          {
            "name": "teljes kiőrlésű penne",
            "quantity": 350,
            "unit": "g"
          },
          {
            "name": "vöröslencse",
            "quantity": 150,
            "unit": "g"
          },
          {
            "name": "passzírozott paradicsom",
            "quantity": 500,
            "unit": "g"
          },
          {
            "name": "sárgarépa",
            "quantity": 2,
            "unit": "db"
          },
          {
            "name": "fokhagyma",
            "quantity": 2,
            "unit": "gerezd"
          },
          {
            "name": "parmezán",
            "quantity": 40,
            "unit": "g"
          }
        ],
        "nutrition": {
          "kcal": 560,
          "protein": 27,
          "carbs": 92,
          "fat": 8,
          "fibre": 14
        },
        "steps": [
          "Tedd fel a tésztavizet. A répát reszeld le, a fokhagymát zúzd össze.",
          "Kevés olajon pirítsd 2 percig a répát és a fokhagymát, add hozzá a lencsét, a paradicsomot és 3 dl vizet. Főzd 12 percig.",
          "Közben főzd meg a tésztát.",
          "Keverd össze, reszelj rá parmezánt."
        ]
      }
    },
    {
      "breakfast": {
        "name": "Rántotta paradicsommal, teljes kiőrlésű kenyérrel",
        "minutes": 10,
        "category": "tojas",
        "why": "Teljes értékű fehérje és rostos kenyér.",
        "kidNote": "A koktélparadicsomot negyedeld.",
        "ingredients": [
          {
            "name": "tojás",
            "quantity": 6,
            "unit": "db"
          },
          {
            "name": "koktélparadicsom",
            "quantity": 200,
            "unit": "g"
          },
          {
            "name": "teljes kiőrlésű kenyér",
            "quantity": 6,
            "unit": "szelet"
          },
          {
            "name": "vaj",
            "quantity": 15,
            "unit": "g"
          }
        ],
        "nutrition": {
          "kcal": 380,
          "protein": 21,
          "carbs": 30,
          "fat": 19,
          "fibre": 5
        },
        "steps": [
          "Verd fel a tojásokat egy csipet sóval.",
          "Olvaszd meg a vajat, közepes lángon, lassan kevergetve süsd a tojást 3 percig.",
          "Tálald pirítóssal és paradicsommal."
        ]
      },
      "dinner": {
        "name": "Csirkés-zöldséges serpenyős kuszkusszal",
        "minutes": 20,
        "category": "szarnyas",
        "why": "Sovány fehérje sok színes zöldséggel, teljes kiőrlésű körettel.",
        "kidNote": "A szójaszószt a végén, a felnőttek adagjára add.",
        "ingredients": [
          {
            "name": "csirkemell",
            "quantity": 500,
            "unit": "g"
          },
          {
            "name": "cukkini",
            "quantity": 1,
            "unit": "db"
          },
          {
            "name": "kaliforniai paprika",
            "quantity": 2,
            "unit": "db"
          },
          {
            "name": "sárgarépa",
            "quantity": 2,
            "unit": "db"
          },
          {
            "name": "teljes kiőrlésű kuszkusz",
            "quantity": 250,
            "unit": "g"
          },
          {
            "name": "csökkentett sótartalmú szójaszósz",
            "quantity": 2,
            "unit": "ek"
          }
        ],
        "nutrition": {
          "kcal": 510,
          "protein": 42,
          "carbs": 58,
          "fat": 9,
          "fibre": 9
        },
        "steps": [
          "Forralj fel 3,5 dl vizet, öntsd a kuszkuszra, fedd le.",
          "A csirkét és a zöldségeket vágd vékony csíkokra.",
          "Forró serpenyőben süsd a csirkét 5 percig, add hozzá a zöldségeket, pirítsd további 6 percig.",
          "Villával lazítsd fel a kuszkuszt, és tálald a csirkével."
        ]
      }
    },
    {
      "breakfast": {
        "name": "Túrókrém zöldséghasábokkal és kenyérrel",
        "minutes": 8,
        "category": "tejtermek",
        "why": "Fehérjedús, és már reggel van zöldség a tányéron.",
        "kidNote": "A répát vékony hasábokra vágd, a 2 évesnek reszeld.",
        "ingredients": [
          {
            "name": "tehéntúró",
            "quantity": 400,
            "unit": "g"
          },
          {
            "name": "natúr joghurt",
            "quantity": 150,
            "unit": "g"
          },
          {
            "name": "snidling",
            "quantity": 1,
            "unit": "csomó"
          },
          {
            "name": "kígyóuborka",
            "quantity": 1,
            "unit": "db"
          },
          {
            "name": "sárgarépa",
            "quantity": 2,
            "unit": "db"
          },
          {
            "name": "teljes kiőrlésű kenyér",
            "quantity": 6,
            "unit": "szelet"
          }
        ],
        "nutrition": {
          "kcal": 340,
          "protein": 24,
          "carbs": 36,
          "fat": 10,
          "fibre": 6
        },
        "steps": [
          "A túrót villával törd össze, keverd el a joghurttal és az aprított snidlinggel.",
          "Vágd hasábokra az uborkát és a répát.",
          "Kend a krémet a kenyérre, a zöldséget add mellé."
        ]
      },
      "dinner": {
        "name": "Enyhe csicseriborsós-spenótos curry bulgurral",
        "minutes": 20,
        "category": "huvelyes",
        "why": "Hüvelyes és leveles zöld egy lábasban, sok rosttal.",
        "kidNote": "Csak enyhe curryport használj, a csípőset a felnőttek külön adják hozzá. A csicseriborsót a 2 évesnek nyomd szét.",
        "ingredients": [
          {
            "name": "csicseriborsó konzerv",
            "quantity": 2,
            "unit": "db"
          },
          {
            "name": "bébispenót",
            "quantity": 200,
            "unit": "g"
          },
          {
            "name": "kókusztej",
            "quantity": 400,
            "unit": "ml"
          },
          {
            "name": "passzírozott paradicsom",
            "quantity": 300,
            "unit": "g"
          },
          {
            "name": "bulgur",
            "quantity": 250,
            "unit": "g"
          },
          {
            "name": "enyhe curry fűszerkeverék",
            "quantity": 2,
            "unit": "tk"
          }
        ],
        "nutrition": {
          "kcal": 620,
          "protein": 21,
          "carbs": 78,
          "fat": 24,
          "fibre": 15
        },
        "steps": [
          "Tedd fel a bulgurt dupla mennyiségű vízben, főzd 12 percig.",
          "Egy lábasban melegítsd fel a currypor felét kevés olajon, öntsd rá a paradicsomot és a kókusztejet.",
          "Add hozzá a leöblített csicseriborsót, főzd 8 percig.",
          "A végén keverd bele a spenótot, amíg összeesik."
        ]
      }
    },
    {
      "breakfast": {
        "name": "Banános-zabos palacsinta",
        "minutes": 15,
        "category": "gabona",
        "why": "Liszt és cukor nélkül, a banán édesít.",
        "kidNote": "Kis korongokat süss, kézzel is ehető.",
        "ingredients": [
          {
            "name": "banán",
            "quantity": 3,
            "unit": "db"
          },
          {
            "name": "tojás",
            "quantity": 3,
            "unit": "db"
          },
          {
            "name": "zabpehely",
            "quantity": 150,
            "unit": "g"
          },
          {
            "name": "natúr joghurt",
            "quantity": 200,
            "unit": "g"
          }
        ],
        "nutrition": {
          "kcal": 390,
          "protein": 17,
          "carbs": 56,
          "fat": 10,
          "fibre": 6
        },
        "steps": [
          "Turmixold simára a banánt, a tojást és a zabpelyhet.",
          "Kevés olajon süss kis korongokat, oldalanként 2 percig.",
          "Joghurttal tálald."
        ]
      },
      "dinner": {
        "name": "Tonhalas tészta zöldborsóval",
        "minutes": 15,
        "category": "hal",
        "why": "A hét második hala, kamrából is elkészíthető.",
        "kidNote": "Semmi külön teendő, enyhe ízű.",
        "ingredients": [
          {
            "name": "teljes kiőrlésű fusilli",
            "quantity": 350,
            "unit": "g"
          },
          {
            "name": "tonhal konzerv (sós lében)",
            "quantity": 3,
            "unit": "db"
          },
          {
            "name": "fagyasztott zöldborsó",
            "quantity": 300,
            "unit": "g"
          },
          {
            "name": "natúr krémsajt",
            "quantity": 150,
            "unit": "g"
          },
          {
            "name": "citrom",
            "quantity": 1,
            "unit": "db"
          }
        ],
        "nutrition": {
          "kcal": 560,
          "protein": 36,
          "carbs": 74,
          "fat": 12,
          "fibre": 11
        },
        "steps": [
          "Főzd meg a tésztát, az utolsó 3 percre add hozzá a borsót.",
          "Szűrd le, egy merőkanál főzővizet tegyél félre.",
          "Keverd el a krémsajtot a főzővízzel és a citrom levével, forgasd bele a tésztát és a lecsepegtetett tonhalat."
        ]
      }
    },
    {
      "breakfast": {
        "name": "Avokádós-tojásos pirítós",
        "minutes": 10,
        "category": "tojas",
        "why": "Jó zsírok az avokádóból, fehérje a tojásból.",
        "kidNote": "A tojást villával törd rá a kenyérre.",
        "ingredients": [
          {
            "name": "teljes kiőrlésű kenyér",
            "quantity": 6,
            "unit": "szelet"
          },
          {
            "name": "avokádó",
            "quantity": 2,
            "unit": "db"
          },
          {
            "name": "tojás",
            "quantity": 4,
            "unit": "db"
          },
          {
            "name": "citrom",
            "quantity": 1,
            "unit": "db"
          }
        ],
        "nutrition": {
          "kcal": 410,
          "protein": 16,
          "carbs": 30,
          "fat": 25,
          "fibre": 9
        },
        "steps": [
          "A tojásokat főzd 8 percig, hűtsd le, pucold meg.",
          "Az avokádót villával törd össze a citrom levével.",
          "Kend a pirítósra, tedd rá a szeletelt tojást."
        ]
      },
      "dinner": {
        "name": "Darált marhás-babos tortilla serpenyőben",
        "minutes": 20,
        "category": "voroshus",
        "why": "Kevés vörös hús, babbal és zöldséggel nyújtva.",
        "kidNote": "Chili nélkül készül, a felnőttek utólag fűszerezik.",
        "ingredients": [
          {
            "name": "darált marhahús",
            "quantity": 350,
            "unit": "g"
          },
          {
            "name": "vörösbab konzerv",
            "quantity": 1,
            "unit": "db"
          },
          {
            "name": "csemegekukorica konzerv",
            "quantity": 1,
            "unit": "db"
          },
          {
            "name": "passzírozott paradicsom",
            "quantity": 300,
            "unit": "g"
          },
          {
            "name": "teljes kiőrlésű tortilla",
            "quantity": 6,
            "unit": "db"
          },
          {
            "name": "reszelt sajt",
            "quantity": 100,
            "unit": "g"
          }
        ],
        "nutrition": {
          "kcal": 640,
          "protein": 36,
          "carbs": 62,
          "fat": 26,
          "fibre": 11
        },
        "steps": [
          "Pirítsd le a darált húst 6 perc alatt.",
          "Add hozzá a leöblített babot, a kukoricát és a paradicsomot, főzd 6 percig.",
          "Töltsd a tortillákba, szórd meg sajttal, hajtsd félbe.",
          "Száraz serpenyőben pirítsd oldalanként 1 percig."
        ]
      }
    },
    {
      "breakfast": {
        "name": "Éjszakai zab almával és fahéjjal",
        "minutes": 5,
        "category": "gabona",
        "why": "Előző este elkészül, reggel csak ki kell venni.",
        "kidNote": "Az almát reszelve add hozzá.",
        "ingredients": [
          {
            "name": "zabpehely",
            "quantity": 200,
            "unit": "g"
          },
          {
            "name": "tej",
            "quantity": 500,
            "unit": "ml"
          },
          {
            "name": "natúr joghurt",
            "quantity": 200,
            "unit": "g"
          },
          {
            "name": "alma",
            "quantity": 2,
            "unit": "db"
          },
          {
            "name": "fahéj",
            "quantity": 1,
            "unit": "tk"
          }
        ],
        "nutrition": {
          "kcal": 400,
          "protein": 16,
          "carbs": 62,
          "fat": 10,
          "fibre": 8
        },
        "steps": [
          "Előző este keverd össze a zabpelyhet, a tejet, a joghurtot és a fahéjat.",
          "Tedd a hűtőbe éjszakára.",
          "Reggel reszeld rá az almát."
        ]
      },
      "dinner": {
        "name": "Zöldséges frittata salátával",
        "minutes": 20,
        "category": "tojas",
        "why": "Húsmentes vacsora teljes értékű fehérjével.",
        "kidNote": "Szeletekre vágva kézből is ehető.",
        "ingredients": [
          {
            "name": "tojás",
            "quantity": 8,
            "unit": "db"
          },
          {
            "name": "cukkini",
            "quantity": 1,
            "unit": "db"
          },
          {
            "name": "bébispenót",
            "quantity": 100,
            "unit": "g"
          },
          {
            "name": "feta sajt",
            "quantity": 100,
            "unit": "g"
          },
          {
            "name": "jégsaláta",
            "quantity": 1,
            "unit": "fej"
          },
          {
            "name": "teljes kiőrlésű kenyér",
            "quantity": 4,
            "unit": "szelet"
          }
        ],
        "nutrition": {
          "kcal": 450,
          "protein": 28,
          "carbs": 22,
          "fat": 27,
          "fibre": 4
        },
        "steps": [
          "Melegítsd elő a sütő grillfokozatát. A cukkinit reszeld le, nyomkodd ki a levét.",
          "Sütőálló serpenyőben pirítsd 3 percig a cukkinit, add hozzá a spenótot.",
          "Öntsd rá a felvert tojást, morzsold rá a fetát, süsd 4 percig a tűzhelyen.",
          "Tedd a grill alá 4 percre. Salátával és kenyérrel tálald."
        ]
      }
    }
  ]
};
