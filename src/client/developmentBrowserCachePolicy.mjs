// @ts-check

const VERSIONED_APPLICATION_CACHE_NAME =
  /^vincity-(?:shell|runtime)-v[1-9]\d*(?:-[a-z0-9][a-z0-9._-]*)?$/;

/**
 * @param {{
 *   isViteDevelopment: boolean,
 *   isOptimizedDevelopmentPreview?: boolean,
 *   isCuratorReview: boolean,
 * }} input
 * @returns {"none" | "clear-development" | "register-offline-shell"}
 */
export function resolveBrowserCacheStartupAction({
  isViteDevelopment,
  isOptimizedDevelopmentPreview = false,
  isCuratorReview,
}) {
  if (isCuratorReview) return "none";
  return isViteDevelopment || isOptimizedDevelopmentPreview
    ? "clear-development"
    : "register-offline-shell";
}

/**
 * Select only Vincity's versioned application-shell and runtime caches. World
 * packs deliberately use a different prefix and must survive development
 * cleanup.
 *
 * @param {readonly unknown[]} cacheNames
 * @returns {string[]}
 */
export function selectVincityApplicationCacheNames(cacheNames) {
  return [
    ...new Set(
      cacheNames.filter(
        (name) =>
          typeof name === "string" &&
          VERSIONED_APPLICATION_CACHE_NAME.test(name),
      ),
    ),
  ];
}

function comparableUrl(value) {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

/**
 * Select registrations for Vincity's `sw.js` that can control the current
 * page. An unrelated worker at the same origin or outside the current scope is
 * left untouched.
 *
 * @param {readonly ServiceWorkerRegistration[]} registrations
 * @param {string} documentUrl
 * @returns {ServiceWorkerRegistration[]}
 */
export function selectVincityServiceWorkerRegistrations(
  registrations,
  documentUrl,
) {
  let page;
  try {
    page = new URL(documentUrl);
  } catch {
    return [];
  }

  return registrations.filter((registration) => {
    let scope;
    try {
      scope = new URL(registration?.scope);
    } catch {
      return false;
    }
    if (
      scope.origin !== page.origin ||
      !page.pathname.startsWith(scope.pathname)
    ) {
      return false;
    }

    const expectedScriptUrl = comparableUrl(new URL("sw.js", scope).href);
    return [
      registration.installing,
      registration.waiting,
      registration.active,
    ].some(
      (worker) =>
        typeof worker?.scriptURL === "string" &&
        comparableUrl(worker.scriptURL) === expectedScriptUrl,
    );
  });
}
