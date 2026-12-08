// Lets `node --test` run the app's TypeScript as written: extensionless and
// "@/..." imports, and JSON files. No test framework or bundler needed.
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/") || /^\.\.?\//.test(specifier)) {
      const base = specifier.startsWith("@/")
        ? path.join(root, specifier.slice(2))
        : path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const file of [base, `${base}.ts`, `${base}.tsx`]) {
        if (existsSync(file) && path.extname(file)) {
          return { url: pathToFileURL(file).href, shortCircuit: true };
        }
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith("file:") && url.endsWith(".json") && !url.includes("node_modules")) {
      return {
        format: "module",
        source: `export default ${readFileSync(fileURLToPath(url), "utf8")}`,
        shortCircuit: true,
      };
    }
    return next(url, context);
  },
});
