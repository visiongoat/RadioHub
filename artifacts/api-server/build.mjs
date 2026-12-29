import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { rm, writeFile } from "node:fs/promises";
import {
  assertProductionMetafile,
  productionDatabaseBoundaryPlugin,
  inspectProductionDependencyGraph,
} from "./scripts/production-database-boundary.mjs";

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  inspectProductionDependencyGraph([path.join(artifactDir, "package.json")]);
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });

  // ENTRY env var lets Docker builds pick a specific server bundle:
  //   src/index.ts (default), src/index-web.ts, src/index-api.ts, src/index-proxy.ts
  const entryRel = process.env.ENTRY || "src/index.ts";
  if (
    ![
      "src/index.ts",
      "src/index-api.ts",
      "src/index-web.ts",
      "src/index-proxy.ts",
    ].includes(entryRel)
  )
    throw new Error("Unsupported production ENTRY: " + entryRel);
  const entryAbs = path.resolve(artifactDir, entryRel);

  const result = await esbuild({
    metafile: true,
    entryPoints: [entryAbs, path.join(artifactDir, 'src/scripts/repair-legacy-user-handles.ts')],
    // Keep the maintenance command at a stable, documented path in production deploys.
    outbase: path.join(artifactDir, 'src'),
    entryNames: '[name]',
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    // Some packages may not be bundleable, so we externalize them, we can add more here as needed.
    // Some of the packages below may not be imported or installed, but we're adding them in case they are in the future.
    // Examples of unbundleable packages:
    // - uses native modules and loads them dynamically (e.g. sharp)
    // - use path traversal to read files (e.g. @google-cloud/secret-manager loads sibling .proto files)
    external: [
      "*.node",
      // init() resolves a sibling data module relative to the installed package.
      // Bundling it makes require.resolve("./ip_supalite") run from dist/.
      "ip3country",
      "sharp",
      "better-sqlite3",
      "sqlite3",
      "canvas",
      "bcrypt",
      "argon2",
      "fsevents",
      "re2",
      "farmhash",
      "xxhash-addon",
      "bufferutil",
      "utf-8-validate",
      "ssh2",
      "cpu-features",
      "dtrace-provider",
      "isolated-vm",
      "lightningcss",
      "pg-native",
      "oracledb",
      "nodemailer",
      "handlebars",
      "knex",
      "typeorm",
      "protobufjs",
      "onnxruntime-node",
      "@tensorflow/*",
      "@prisma/client",
      "@mikro-orm/*",
      "@grpc/*",
      "@swc/*",
      "@aws-sdk/*",
      "@azure/*",
      "@opentelemetry/*",
      "@google-cloud/*",
      "@google/*",
      "googleapis",
      "firebase-admin",
      "@parcel/watcher",
      "@sentry/profiling-node",
      "@tree-sitter/*",
      "aws-sdk",
      "classic-level",
      "dd-trace",
      "ffi-napi",
      "grpc",
      "hiredis",
      "kerberos",
      "leveldown",
      "miniflare",
      "mysql2",
      "newrelic",
      "odbc",
      "piscina",
      "realm",
      "ref-napi",
      "rocksdb",
      "sass-embedded",
      "sequelize",
      "serialport",
      "snappy",
      "tinypool",
      "usb",
      "workerd",
      "wrangler",
      "zeromq",
      "zeromq-prebuilt",
      "playwright",
      "puppeteer",
      "puppeteer-core",
      "electron",
    ],
    sourcemap: "linked",
    plugins: [
      productionDatabaseBoundaryPlugin(),
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ["pino-pretty"] }),
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
  });
  const report = assertProductionMetafile(result.metafile);
  await writeFile(
    path.join(distDir, "production-dependency-report.json"),
    JSON.stringify(
      { entry: entryRel, ...report, metafile: result.metafile },
      null,
      2,
    ),
  );
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
