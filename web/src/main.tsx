import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/fonts";
import "./styles/global.css";
import { injectColorTokens } from "./styles/tokens";
import App from "./App";

injectColorTokens();

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element in index.html");
}

// Render at once. The headline is text, so it paints before the data and the fonts arrive.
createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
