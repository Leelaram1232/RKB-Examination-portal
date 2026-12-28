import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { setUpAndroidApp } from "./lib/androidApp";
import { setUpDesktopApp } from "./lib/desktopApp";

setUpDesktopApp();
setUpAndroidApp();

// After an update the old files are gone from the server. A page that was open the whole time gets the new version by itself,
// but never while a student is in an exam.
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('rkb-new-version') || 0);
  if (/^\/exam\//.test(window.location.pathname) || Date.now() - last < 60_000) return;
  sessionStorage.setItem('rkb-new-version', String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(<App />);
