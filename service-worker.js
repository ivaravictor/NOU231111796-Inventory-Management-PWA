const CACHE_NAME = "nou231111796-inventory-v4";

const APP_FILES = [
    "./",
    "./index.html",
    "./styles.css",
    "./app.js",
    "./auth.js",
    "./supabase-config.js",
    "./manifest.json",
    "./icons/icon-192.png",
    "./icons/icon-512.png"
];

// INSTALL: Cache the complete application shell.
self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_FILES))
            .then(() => self.skipWaiting())
    );
});

// ACTIVATE: Remove outdated Nou231111796 application caches.
self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((cacheNames) => {
                return Promise.all(
                    cacheNames
                        .filter((name) =>
                            name.startsWith("nou231111796-inventory-") &&
                            name !== CACHE_NAME
                        )
                        .map((name) => caches.delete(name))
                );
            })
            .then(() => self.clients.claim())
    );
});

// FETCH: Network first, cache fallback.
self.addEventListener("fetch", (event) => {
    if (event.request.method !== "GET") return;

    const requestURL = new URL(event.request.url);

    // Never intercept Supabase or other external requests.
    if (requestURL.origin !== self.location.origin) return;

    // Handle application navigation.
    if (event.request.mode === "navigate") {
        event.respondWith(
            fetch(event.request)
                .catch(async () => {
                    const cache = await caches.open(CACHE_NAME);

                    return (
                        await cache.match("./index.html")
                    ) || Response.error();
                })
        );

        return;
    }

    // Only handle files included in the application shell.
    const appFileURLs = APP_FILES.map(
        (file) => new URL(file, self.registration.scope).href
    );

    if (!appFileURLs.includes(requestURL.href)) return;

    event.respondWith(
        (async () => {
            const cache = await caches.open(CACHE_NAME);

            try {
                const networkResponse = await fetch(event.request);

                if (networkResponse && networkResponse.ok) {
                    await cache.put(
                        event.request,
                        networkResponse.clone()
                    );
                }

                return networkResponse;

            } catch (error) {
                const cachedResponse = await cache.match(event.request);

                return cachedResponse || Response.error();
            }
        })()
    );
});