import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./index.css";
import { applyAppearance, watchSystemTheme } from "./lib/appearance";

// Apply theme, density and text sizes before the first render (no flash of the wrong theme).
applyAppearance();
watchSystemTheme();

createRoot(document.getElementById("root")!).render(<App />);
