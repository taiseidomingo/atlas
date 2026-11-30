// Cross-platform Android build: node scripts/android-build.mjs <target> <gradleTask>
//   target:     prod | dev   (prod forces CAP_TARGET=prod; dev uses .env.capacitor as is)
//   gradleTask: assembleRelease | bundleRelease | assembleDebug
// Works in Windows cmd/PowerShell as well as POSIX shells (no `VAR=x cmd` syntax).
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [target = "prod", task = "assembleRelease"] = process.argv.slice(2);
if (target === "prod") process.env.CAP_TARGET = "prod";

const run = (cmd, cwd) => execSync(cmd, { stdio: "inherit", cwd, env: process.env });

run("node scripts/write-www-config.mjs");
run("npx cap sync android");

// Capacitor 7 needs JDK 21. Prefer Android Studio's bundled JDK (jbr) unless
// ATLAS_JAVA_HOME is set, so a global JAVA_HOME pointing at JDK 17 doesn't break the build.
const studioJbr = [
  process.env.ATLAS_JAVA_HOME,
  "C:\\Program Files\\Android\\Android Studio\\jbr",
  "/Applications/Android Studio.app/Contents/jbr/Contents/Home",
  "/opt/android-studio/jbr",
].find((p) => p && fs.existsSync(path.join(p, "bin")));
if (studioJbr) {
  process.env.JAVA_HOME = studioJbr;
  console.log(`[atlas] JAVA_HOME=${studioJbr}`);
}

const androidDir = path.resolve("android");
const gradlew = process.platform === "win32" ? `"${path.join(androidDir, "gradlew.bat")}"` : "./gradlew";
run(`${gradlew} ${task}`, androidDir);

const out = {
  assembleRelease: "android/app/build/outputs/apk/release/app-release.apk",
  bundleRelease: "android/app/build/outputs/bundle/release/app-release.aab",
  assembleDebug: "android/app/build/outputs/apk/debug/app-debug.apk",
}[task];
if (out) console.log(`\n[atlas] Built: ${out}`);
