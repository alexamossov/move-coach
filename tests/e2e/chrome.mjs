// Chrome for Testing for the automated tests, downloaded into .cache on first
// use. Set CHROME to use another build instead.
import { Browser, detectBrowserPlatform, install, resolveBuildId } from "@puppeteer/browsers";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CACHE_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../.cache");

export async function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  const platform = detectBrowserPlatform();
  const buildId = await resolveBuildId(Browser.CHROME, platform, "stable");
  const { executablePath } = await install({ browser: Browser.CHROME, buildId, platform, cacheDir: CACHE_DIR });
  return executablePath;
}
