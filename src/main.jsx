import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

window.fs = {
  async readFile(path) {
    const response = await fetch(`/${encodeURIComponent(path)}`);
    if (!response.ok) {
      throw new Error(`Unable to read ${path}`);
    }
    return response.text();
  },
};

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
