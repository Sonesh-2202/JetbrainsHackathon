import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/fonts";
import "./styles/global.css";
import { injectColorTokens } from "./styles/tokens";
import { StyleTile } from "./styletile/StyleTile";

injectColorTokens();

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element in index.html");
}

createRoot(rootElement).render(
  <StrictMode>
    <StyleTile />
  </StrictMode>,
);
