// Copies the aggregate JSON written by the pipeline into web/public/data. Files are copied as-is.
// web/public/data is gitignored until open question 2 (binned data in a public demo) is answered.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(webRoot, "..", "scratch", "aggregates");
const publicRoot = resolve(webRoot, "public");
const target = join(publicRoot, "data");

if (!existsSync(join(source, "index.json"))) {
  console.error(`No aggregates at ${source}. Run: .venv\\Scripts\\python.exe -m pipeline.cli build`);
  process.exit(1);
}

// Only ever clear inside web/public/data.
if (!target.startsWith(publicRoot + "\\") && !target.startsWith(publicRoot + "/")) {
  throw new Error(`Refusing to clear ${target}`);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });

let files = 0;
let bytes = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path);
    } else {
      files += 1;
      bytes += statSync(path).size;
    }
  }
};
walk(target);
console.log(
  `Copied ${files} files (${(bytes / 1e6).toFixed(2)} MB) from ${relative(webRoot, source)} to ${relative(webRoot, target)}.`,
);
