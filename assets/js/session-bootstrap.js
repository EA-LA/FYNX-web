import { auth } from "../../auth/firebase.js?v=20261206-clean-urls-1";
import { bootstrapSession } from "./session-manager.js?v=20261206-clean-urls-1";

// Public browsing is the default, including the dashboard. Personal account screens require a session.
// Keep in sync with PRIVATE_PAGES in auth-gate.js (checked by scripts/test-auth-gate.cjs).
const privatePages = new Set(["profile", "account-settings", "security", "notifications", "preferences"]);
const pageName = (location.pathname.split("/").pop() || "").toLowerCase().replace(/\.html$/, '');
const protectedPage = [...privatePages].some(name => name.replace(/\.html$/, '') === pageName);

function removeLegacyRestoreUi() {
  const selectors = [
    "#sessionRestoreScreen",
    "#session-restore-screen",
    "#authRestoreScreen",
    "#auth-restore-screen",
    ".session-restore-screen",
    ".auth-restore-screen",
    ".session-restore-overlay",
    ".auth-restore-overlay",
    ".session-bootstrap-loader",
    ".session-loader-overlay",
    ".auth-loader-overlay"
  ];

  selectors.forEach((selector) => {
    document.querySelectorAll(selector).forEach((node) => node.remove());
  });

  document.body?.classList.remove("session-restoring", "auth-restoring", "session-loading", "auth-loading");
}

function runSessionBootstrap() {
  bootstrapSession({
    auth,
    protectedPage,
    loginPage: false,
    loginRedirect: "/home"
  }).then((result) => {
    // Reveal a members-only page only for a confirmed, unexpired session; otherwise go to sign in.
    if (!protectedPage) return;
    if (result?.user && !result.redirected) window.FynxAuthGate?.release();
    else if (!result?.redirected) location.replace(window.FynxAuthGate?.loginUrl() || "/auth/login");
  }).catch((error) => {
    window.FynxMonitor?.report('auth', 'session-bootstrap', error);
    console.error("Session bootstrap failed", error);
  });
}

function initSilently() {
  removeLegacyRestoreUi();
  window.setTimeout(runSessionBootstrap, 0);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSilently, { once: true });
} else {
  initSilently();
}
