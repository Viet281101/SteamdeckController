import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import {
  applyThemeToDocument,
  loadStoredSettings,
  SettingsProvider,
} from "./lib/settingsStore";
import "./index.css";

const initialSettings = loadStoredSettings();
applyThemeToDocument(
  initialSettings.theme,
  initialSettings.accent,
  initialSettings.fontScale,
);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <SettingsProvider>
      <App />
    </SettingsProvider>
  </React.StrictMode>,
);
