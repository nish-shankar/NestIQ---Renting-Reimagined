import { findAdapter } from "./adapters";
import { mountSidebar, unmountSidebar } from "./sidebar/mount";

/**
 * Content script entry. Runs on every supported listing site. Picks the
 * right adapter for the current URL, extracts listing data, and mounts
 * the sidebar. Re-runs on SPA navigation by observing URL changes.
 */

console.log("[NestIQ] content script loaded on", window.location.href);

let lastUrl = "";
let lastPrice = 0;
let shellMounted = false;

function tryRender() {
  const adapter = findAdapter(window.location.href);
  if (!adapter) {
    console.log("[NestIQ] no adapter for this URL");
    unmountSidebar();
    shellMounted = false;
    return;
  }

  // Mount the shell immediately so the user always sees the extension is
  // alive, even if extraction hasn't succeeded yet.
  if (!shellMounted) {
    console.log("[NestIQ] adapter matched, mounting shell");
    mountSidebar(null);
    shellMounted = true;
  }

  const listing = adapter.extract();
  if (!listing) {
    console.log("[NestIQ] extraction returned null — page may have drifted");
    return;
  }

  if (listing.url === lastUrl && listing.price === lastPrice) {
    return;
  }
  lastUrl = listing.url;
  lastPrice = listing.price;

  console.log("[NestIQ] re-rendering with listing", listing);
  mountSidebar(listing);
}

// Initial attempt after document_idle.
tryRender();

// Retry a few times because Zillow hydrates __NEXT_DATA__ asynchronously
// on some routes and the DOM selectors may not be stable on first paint.
const retryDelays = [500, 1500, 3000];
retryDelays.forEach((delay) => setTimeout(tryRender, delay));

// Watch for SPA navigation (pushState / replaceState / popstate).
const origPush = history.pushState;
history.pushState = function (...args) {
  origPush.apply(this, args);
  setTimeout(tryRender, 500);
};
const origReplace = history.replaceState;
history.replaceState = function (...args) {
  origReplace.apply(this, args);
  setTimeout(tryRender, 500);
};
window.addEventListener("popstate", () => setTimeout(tryRender, 500));

// Watch for DOM mutations within a bounded window — once the sidebar is
// mounted and the URL is stable, we stop observing to save cycles.
const observer = new MutationObserver(() => {
  if (lastPrice === 0) tryRender();
});
observer.observe(document.body, { childList: true, subtree: true });
setTimeout(() => observer.disconnect(), 10_000);
