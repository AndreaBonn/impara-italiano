/* ============================================================
   Sesja dnia: jeden przycisk zamiast trzech decyzji.
   ============================================================ */
const { test, expect } = require("@playwright/test");

async function oggi(page) {
  await page.goto("/index.html#/oggi");
  await page.waitForFunction(() => window.Views && window.Views.oggi && window.Core.getLesson("a1-u01-l2"));
  await page.waitForSelector(".list-row");
}

/** Creates n mistake cards with a due date in the past. */
async function zalegleBledy(page, n) {
  return page.evaluate(ile => {
    const L = window.Core.getLesson("a1-u01-l2").lesson;
    const klucze = [];
    for (let i = 0; i < ile && i < L.exercises.length; i++) {
      const k = window.Errors.record(L, i, false).key;
      window.Core.state.errors[k].due = Date.now() - 1000;
      klucze.push(k);
    }
    return klucze;
  }, n);
}

/* The session is never empty and that is its point: generated tasks are
   always available, so there is always something to fill ten minutes with.
   If it showed "nothing today" when nothing was due, it would send the
   student back to the choice it exists to spare them. */
test("the session has something to offer even when nothing is due", async ({ page }) => {
  await oggi(page);
  const zalegle = await page.evaluate(() =>
    window.Errors.dueCount() + window.Core.dueCards().length);
  expect(zalegle, "a start with nothing due").toBe(0);

  await expect(page.locator(".js-start")).toBeVisible();
  await page.locator(".js-start").click();
  await expect(page.locator(".exq")).toBeVisible();
});

/* A part with nothing in it is a sentence, not a row with a zero: two of
   three rows used to say "0". */
test("the session lists only the parts that hold something, and counts them", async ({ page }) => {
  await oggi(page);
  await expect(page.locator(".stack .list-row")).toHaveCount(1);
  await expect(page.locator(".today-quiet")).toBeVisible();

  await zalegleBledy(page, 3);
  await page.reload();
  await page.waitForSelector(".js-start");
  await expect(page.locator(".stack .list-row")).toHaveCount(2);
  await expect(page.locator(".today-quiet")).toHaveCount(0);

  const etykieta = await page.locator(".js-start").innerText();
  expect(etykieta, "the button carries the number of tasks").toMatch(/\d/);
});

test("the run shows the tasks and ends with a summary", async ({ page }) => {
  await oggi(page);
  await zalegleBledy(page, 2);
  await page.reload();
  await page.waitForSelector(".js-start");
  await page.locator(".js-start").click();

  await expect(page.locator(".exq")).toBeVisible();

  /* We walk through every task: the answer does not matter, what counts is
     that the run reaches the end and loses no step. */
  let poprzednie = null, zablokowane = 0;
  for (let krok = 0; krok < 20; krok++) {
    if (await page.locator(".summary").count()) break;
    const check = page.locator(".exq .js-check").first();
    if (await check.count() && await check.isEnabled()) {
      const inp = page.locator(".exq .js-in, .exq .js-gap").first();
      if (await inp.count()) await inp.fill("cokolwiek");
      const radio = page.locator('.exq input[type="radio"]').first();
      if (await radio.count()) await radio.check();
      /* A checkbox, not a radio: "multi" refuses an empty answer on purpose
         (exercises-choice.js), so without this tick onDone never fires, the
         "next" button stays hidden and the loop spins to its last turn. */
      const box = page.locator('.exq input[type="checkbox"]').first();
      if (await box.count()) await box.check();
      await check.click();
    }
    const next = page.locator(".js-next");
    if (await next.count() && await next.isVisible()) await next.click();
    else await page.waitForTimeout(120);

    /* A task we cannot answer has to say so. Otherwise the run leaves behind
       nothing but ".summary is not visible" after every turn, and the type
       that blocked it has to be dug out by hand — which is what happened
       here: the session's drills are drawn from the current day
       (views-today.js), so the exercise that turns up first changes daily
       and a type the loop cannot handle only shows up on some dates. */
    const exq = page.locator(".exq").first();
    /* The signature is the task's own text. data-idx is NOT usable here: it
       numbers the exercise inside its lesson, so two tasks in a row can carry
       the same one. And it is read only when .exq is still there — after the
       last task the run swaps it for .summary, and waiting for a locator that
       will never appear turns the end of the run into a timeout. */
    const firma = (await exq.count()) ? (await exq.innerText()).slice(0, 120) : null;
    if (firma !== null && firma === poprzednie) zablokowane++;
    else zablokowane = 0;
    poprzednie = firma;
    if (zablokowane >= 8) {
      throw new Error("the run is stuck on a task the loop cannot answer:\n" + firma);
    }
  }

  await expect(page.locator(".summary")).toBeVisible();
});

test("a closed session is recorded under today's date", async ({ page }) => {
  await oggi(page);
  const zapis = await page.evaluate(async () => {
    window.Core.state.session = { date: window.Core.today(), score: 5, total: 8 };
    window.Core.save();
    /* save() is debounced by 180 ms: without waiting, the reload would
       overtake the save and the test would measure a race, not behaviour. */
    await new Promise(r => setTimeout(r, 300));
    return window.Core.state.session.date;
  });
  expect(zapis).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  await page.reload();
  await page.waitForSelector(".list-row");
  await expect(page.locator(".today-done"), "the notice about a closed session").toBeVisible();
});

test("rail prowadzi do sesji dnia", async ({ page }) => {
  await page.goto("/index.html");
  await page.waitForFunction(() => window.App);
  await page.locator('.rail__item[data-route="oggi"]').click();
  await expect(page).toHaveURL(/#\/oggi/);
  await expect(page.locator('.rail__item[data-route="oggi"]')).toHaveAttribute("aria-current", "page");
});

test("the daily session strings exist in five languages", async ({ page }) => {
  await oggi(page);
  await zalegleBledy(page, 2);
  const braki = await page.evaluate(async () => {
    const out = {};
    for (const lang of ["pl", "en", "es", "pt", "fr", "de"]) {
      await new Promise(r => window.Core.setLanguage(lang, r));
      window.I18n.set(lang);
      window.App.go("oggi");
      const puste = window.I18n.missing().filter(k => /^today\.|^nav\.today/.test(k));
      if (puste.length) out[lang] = puste;
    }
    return out;
  });
  expect(braki, JSON.stringify(braki)).toEqual({});
});

/** A profile written before the engine reads it. */
async function profil(page, p) {
  await page.addInitScript(x => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("linguai.italiano.v2", JSON.stringify(x));
    sessionStorage.setItem("seeded", "1");
  }, p);
}

function zdane(ids, extra) {
  const lessons = {};
  ids.forEach((id, i) => { lessons[id] = { attempts: 1, score: 9, total: 10, best: 0.9, done: true, ts: i + 1 }; });
  return Object.assign({ schema: 2, onboarded: true, settings: { lang: "en" }, lessons,
    stats: { correct: 9, wrong: 1, lessonsDone: ids.length, days: {} } }, extra || {});
}

/* Today used to only revise: the next lesson showed up as a pointer at the
   END of the session, so whoever used only Today stopped learning new things. */
test("the next lesson leads the screen", async ({ page }) => {
  await profil(page, zdane(["a1-u01-l1", "a1-u01-l2"]));
  await oggi(page);
  const karta = page.locator(".today-next");
  await expect(karta).toBeVisible();
  const nastepna = await page.evaluate(() => window.Core.nextOpenLesson().lesson);
  await expect(karta).toContainText(nastepna.titleIt);
  const yKarta = (await karta.boundingBox()).y;
  const yStart = (await page.locator(".js-start").boundingBox()).y;
  expect(yKarta).toBeLessThan(yStart);
  await karta.locator(".js-next-lesson").click();
  await expect(page).toHaveURL(new RegExp("#/lezione\\?id=" + nastepna.id));
});

/* Without mistakes the drill came from a rotation over every topic, numbers
   included, for a student who had not reached them. */
test("without mistakes the drill comes from a lesson already passed", async ({ page }) => {
  await profil(page, zdane(["a1-u01-l1", "a1-u01-l2", "a1-u01-l3", "a1-u01-l4", "a1-u02-l1", "a1-u02-l2"]));
  await oggi(page);
  const wiersz = page.locator(".stack .list-row").first();
  const etykiety = await page.evaluate(() => ["numeri", "date"].map(id => window.Train.topicLabel(id)));
  const tekst = await wiersz.innerText();
  expect(etykiety.some(e => tekst.indexOf(e) >= 0), tekst).toBe(true);
});

test("a student who passed nothing yet gets the drill as a declared preview", async ({ page }) => {
  await profil(page, zdane([]));
  await oggi(page);
  await expect(page.locator(".stack .list-row").first()).toContainText(
    await page.evaluate(() => window.I18n.t("today.drillPreview")));
});

/* The intro promised "your weakest point" also when there was none. */
test("the intro only promises a weak point when there are mistakes", async ({ page }) => {
  await oggi(page);
  const [cichy, zwykly] = await page.evaluate(() => [window.I18n.t("today.introQuiet"), window.I18n.t("today.intro")]);
  await expect(page.locator(".view-head")).toContainText(cichy);
  await zalegleBledy(page, 2);
  await page.reload();
  await page.waitForSelector(".js-start");
  await expect(page.locator(".view-head")).toContainText(zwykly);
});

test("the streak is named on Today, and only when there is one", async ({ page }) => {
  await profil(page, zdane(["a1-u01-l1"], { streak: { count: 4, lastDay: "2000-01-01", best: 5 } }));
  await oggi(page);
  const pasek = page.locator(".today-streak");
  await expect(pasek).toBeVisible();
  await expect(pasek).toContainText("5");
});

test("a profile with no streak shows no streak line", async ({ page }) => {
  await profil(page, zdane([], { streak: { count: 0, lastDay: null, best: 0 } }));
  await page.goto("/index.html#/oggi");
  await page.waitForFunction(() => window.Views && window.Views.oggi);
  await page.waitForSelector(".js-start");
  /* touchDay() at start begins today's streak at one; reset it to see the empty case. */
  await page.evaluate(() => { window.Core.state.streak.count = 0; window.App.go("percorso"); window.App.go("oggi"); });
  await page.waitForSelector(".js-start");
  await expect(page.locator(".today-streak")).toHaveCount(0);
});

/* The default route was the learning path, a page of about 6500 px: whoever
   comes back every day had to work out what to do. */
test("a student who has started opens the course on Today", async ({ page }) => {
  await profil(page, zdane(["a1-u01-l1"]));
  await page.goto("/index.html");
  await page.waitForFunction(() => window.App && window.Router);
  await expect(page).toHaveURL(/#\/oggi/);
});

test("a student who has only looked around still opens on the path", async ({ page }) => {
  await profil(page, zdane([]));
  await page.goto("/index.html");
  await page.waitForFunction(() => window.App && window.Router && window.Router.current);
  await page.waitForTimeout(300);
  await expect(page).not.toHaveURL(/#\/oggi/);
  expect(await page.evaluate(() => window.Router.current.route)).toBe("percorso");
});

/* Levels load lazily: with A1 finished, only A1 was loaded at start and the
   next lesson (in A2) was invisible, so Today showed no card at all. */
test("with a level finished, the next lesson comes from the next level", async ({ page }) => {
  const A1 = ["a1-u04-l1","a1-u04-l2","a1-u04-l3","a1-u04-l4","a1-u04-test","a1-u05-l1","a1-u05-l2","a1-u05-l3","a1-u05-l4","a1-u05-test","a1-u06-l1","a1-u06-l2","a1-u06-l3","a1-u06-l4","a1-u06-test","a1-u07-l1","a1-u07-l2","a1-u07-l3","a1-u07-l4","a1-u07-test","a1-u01-l1","a1-u01-l2","a1-u01-l3","a1-u01-l4","a1-u01-test","a1-u02-l1","a1-u02-l2","a1-u02-l3","a1-u02-l4","a1-u02-test","a1-u03-l1","a1-u03-l2","a1-u03-l3","a1-u03-l4","a1-u03-test","a1-u08-l1","a1-u08-l2","a1-u08-l3","a1-u08-l4","a1-u08-test","a1-u09-l1","a1-u09-l2","a1-u09-l3","a1-u09-l4","a1-u09-test","a1-u10-l1","a1-u10-l2","a1-u10-l3","a1-u10-l4","a1-u10-test"];
  await profil(page, zdane(A1));
  await oggi(page);
  const karta = page.locator(".today-next");
  await expect(karta).toBeVisible();
  const id = await karta.locator(".js-next-lesson").evaluate(() => window.Core.nextOpenLesson().lesson.id);
  expect(id).toMatch(/^a2-/);
});
