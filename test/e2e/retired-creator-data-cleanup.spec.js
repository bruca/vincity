const { test, expect } = require("@playwright/test");

test.use({ serviceWorkers: "block" });

const DATABASE_NAME = "vincity-creator-contributions";
const COMPLETION_KEY = "vincity.cleanup.retired-creator-contributions";

async function createLegacyDraftDatabase(page) {
  await page.evaluate(
    async ({ databaseName, completionKey }) => {
      localStorage.removeItem(completionKey);
      await new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("drafts", { keyPath: "id" });
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction("drafts", "readwrite");
          transaction.objectStore("drafts").put({
            id: "legacy-draft",
            image: "private-test-placeholder",
          });
          transaction.oncomplete = () => {
            database.close();
            resolve();
          };
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        };
      });
    },
    { databaseName: DATABASE_NAME, completionKey: COMPLETION_KEY },
  );
}

test("app startup deletes retired Creator drafts before marking cleanup complete", async ({
  page,
}) => {
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./");
  await expect
    .poll(() =>
      page.evaluate((key) => localStorage.getItem(key), COMPLETION_KEY),
    )
    .toBe("1");

  await createLegacyDraftDatabase(page);
  await page.reload({ waitUntil: "domcontentloaded" });

  await expect
    .poll(() =>
      page.evaluate(
        async ({ databaseName, completionKey }) => ({
          complete: localStorage.getItem(completionKey),
          databaseStillExists: (await indexedDB.databases()).some(
            ({ name }) => name === databaseName,
          ),
        }),
        { databaseName: DATABASE_NAME, completionKey: COMPLETION_KEY },
      ),
    )
    .toEqual({ complete: "1", databaseStillExists: false });
});
