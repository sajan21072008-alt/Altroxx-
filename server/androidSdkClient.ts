import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface AndroidSdkStatus {
  available: boolean;
  sdkRoot: string | null;
  buildToolsVersion: string | null;
  platform: string | null;
  javaVersion: string | null;
  keystoreReady: boolean;
  tools: {
    javac: string | null;
    aapt2: string | null;
    aapt: string | null;
    d8: string | null;
    zipalign: string | null;
    apksigner: string | null;
    adb: string | null;
    sdkmanager: string | null;
  };
}

export interface BuildApkInput {
  appName: string;
  packageName: string;
  javaSource: string;
  layoutXml?: string;
  stringsXml?: string;
  manifestXml?: string;
  minSdk?: number;
  targetSdk?: number;
  versionCode?: number;
  versionName?: string;
  signal?: AbortSignal;
}

export interface BuildApkResult {
  ok: boolean;
  artifactId?: string;
  downloadPath?: string;
  fileName?: string;
  packageName: string;
  appName: string;
  sizeBytes?: number;
  verified?: boolean;
  buildTimeMs?: number;
  badgingSummary?: string;
  error?: string;
}

interface StoredApk {
  id: string;
  fileName: string;
  buffer: Buffer;
  createdAt: number;
}

const APK_STORE = new Map<string, StoredApk>();
const MAX_STORED_APKS = 15;
const APK_TTL_MS = 60 * 60 * 1000;
const MAX_CONCURRENT_BUILDS = 2;
const MAX_XML_BYTES = 50_000;
let activeBuildCount = 0;

function validateSafeXml(xml: string | undefined, label: string): string | null {
  if (!xml) return null;
  if (xml.length > MAX_XML_BYTES) {
    return `${label} exceeds maximum allowed size (${MAX_XML_BYTES} chars).`;
  }
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    return `${label} contains disallowed DOCTYPE/ENTITY declarations.`;
  }
  return null;
}

function storeApkArtifact(fileName: string, buffer: Buffer): string {
  const now = Date.now();
  for (const [key, item] of APK_STORE.entries()) {
    if (now - item.createdAt > APK_TTL_MS) {
      APK_STORE.delete(key);
    }
  }
  while (APK_STORE.size >= MAX_STORED_APKS) {
    const oldestKey = APK_STORE.keys().next().value;
    if (!oldestKey) break;
    APK_STORE.delete(oldestKey);
  }
  const id = crypto.randomBytes(12).toString('hex');
  APK_STORE.set(id, { id, fileName, buffer, createdAt: now });
  return id;
}

export function getApkArtifact(id: string): StoredApk | null {
  if (!/^[a-f0-9]{24}$/.test(id)) return null;
  const item = APK_STORE.get(id);
  if (!item) return null;
  if (Date.now() - item.createdAt > APK_TTL_MS) {
    APK_STORE.delete(id);
    return null;
  }
  return item;
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function findExecutable(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (await fileExists(candidate)) return candidate;
  }
  return null;
}

async function findLatestSubdir(dirPath: string): Promise<string | null> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const dirs = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    return dirs[0] ?? null;
  } catch {
    return null;
  }
}

export async function getAndroidSdkStatus(): Promise<AndroidSdkStatus> {
  const candidateRoots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    '/opt/android-sdk',
  ].filter((v): v is string => Boolean(v && v.trim()));

  let sdkRoot: string | null = null;
  for (const root of candidateRoots) {
    if (await fileExists(root)) {
      sdkRoot = root;
      break;
    }
  }

  let javaVersion: string | null = null;
  const javac = await findExecutable([
    process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'javac') : '',
    '/usr/lib/jvm/java-17-openjdk-amd64/bin/javac',
    '/usr/bin/javac',
  ].filter(Boolean));

  if (javac) {
    try {
      const { stdout, stderr } = await execFileAsync(javac, ['-version'], { timeout: 5000 });
      javaVersion = (stdout || stderr).trim() || null;
    } catch {
      javaVersion = null;
    }
  }

  if (!sdkRoot) {
    return {
      available: false,
      sdkRoot: null,
      buildToolsVersion: null,
      platform: null,
      javaVersion,
      keystoreReady: false,
      tools: {
        javac,
        aapt2: null,
        aapt: null,
        d8: null,
        zipalign: null,
        apksigner: null,
        adb: null,
        sdkmanager: null,
      },
    };
  }

  const buildToolsVersion = await findLatestSubdir(path.join(sdkRoot, 'build-tools'));
  const platform = await findLatestSubdir(path.join(sdkRoot, 'platforms'));
  const btDir = buildToolsVersion ? path.join(sdkRoot, 'build-tools', buildToolsVersion) : '';

  const [aapt2, aapt, d8, zipalign, apksigner, adb, sdkmanager, keystoreReady] =
    await Promise.all([
      btDir ? findExecutable([path.join(btDir, 'aapt2')]) : Promise.resolve(null),
      btDir ? findExecutable([path.join(btDir, 'aapt')]) : Promise.resolve(null),
      btDir ? findExecutable([path.join(btDir, 'd8')]) : Promise.resolve(null),
      btDir ? findExecutable([path.join(btDir, 'zipalign')]) : Promise.resolve(null),
      btDir ? findExecutable([path.join(btDir, 'apksigner')]) : Promise.resolve(null),
      findExecutable([path.join(sdkRoot, 'platform-tools', 'adb')]),
      findExecutable([path.join(sdkRoot, 'cmdline-tools', 'latest', 'bin', 'sdkmanager')]),
      fileExists(path.join(sdkRoot, 'debug.keystore')),
    ]);

  const androidJarExists = platform
    ? await fileExists(path.join(sdkRoot, 'platforms', platform, 'android.jar'))
    : false;

  const available = Boolean(
    javac && aapt2 && aapt && d8 && zipalign && apksigner && androidJarExists
  );

  return {
    available,
    sdkRoot,
    buildToolsVersion,
    platform,
    javaVersion,
    keystoreReady,
    tools: {
      javac,
      aapt2,
      aapt,
      d8,
      zipalign,
      apksigner,
      adb,
      sdkmanager,
    },
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizePackageName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .replace(/\.{2,}/g, '.');
  if (/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(cleaned)) {
    return cleaned;
  }
  return 'com.altroxx.app';
}

function buildDefaultManifest(
  packageName: string,
  appName: string,
  minSdk: number,
  targetSdk: number,
  versionCode: number,
  versionName: string
): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${packageName}"
    android:versionCode="${versionCode}"
    android:versionName="${escapeXml(versionName)}">
    <uses-sdk android:minSdkVersion="${minSdk}" android:targetSdkVersion="${targetSdk}" />
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:label="@string/app_name"
        android:theme="@android:style/Theme.Material.Light.NoActionBar">
        <activity
            android:name=".MainActivity"
            android:windowSoftInputMode="adjustResize"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;
}

function buildDefaultStrings(appName: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${escapeXml(appName)}</string>
</resources>
`;
}

function buildDefaultLayout(appName: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:gravity="center"
    android:padding="24dp"
    android:background="#060708">
    <TextView
        android:id="@+id/title_text"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="${escapeXml(appName)}"
        android:textColor="#FFFFFF"
        android:textSize="22sp"
        android:textStyle="bold" />
</LinearLayout>
`;
}

async function ensureDebugKeystore(sdkRoot: string): Promise<string> {
  const keystorePath = path.join(sdkRoot, 'debug.keystore');
  if (await fileExists(keystorePath)) {
    return keystorePath;
  }
  const keytool = (await findExecutable([
    '/usr/lib/jvm/java-17-openjdk-amd64/bin/keytool',
    '/usr/bin/keytool',
  ])) || 'keytool';
  await execFileAsync(
    keytool,
    [
      '-genkeypair',
      '-v',
      '-keystore',
      keystorePath,
      '-alias',
      'androiddebugkey',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-storepass',
      'android',
      '-keypass',
      'android',
      '-dname',
      'CN=Android Debug,O=Android,C=US',
    ],
    { timeout: 15000 }
  );
  return keystorePath;
}

export async function buildAndroidApk(input: BuildApkInput): Promise<BuildApkResult> {
  const start = Date.now();
  const appName = input.appName.trim().slice(0, 60) || 'Altroxx App';
  const packageName = sanitizePackageName(input.packageName);
  const minSdk = Math.min(Math.max(input.minSdk ?? 26, 21), 35);
  const targetSdk = Math.min(Math.max(input.targetSdk ?? 35, minSdk), 35);
  const versionCode = Math.max(1, Math.trunc(input.versionCode ?? 1));
  const versionName = (input.versionName || '1.0').trim().slice(0, 24);

  for (const [label, content] of [
    ['layoutXml', input.layoutXml],
    ['stringsXml', input.stringsXml],
    ['manifestXml', input.manifestXml],
  ] as const) {
    const xmlErr = validateSafeXml(content, label);
    if (xmlErr) {
      return {
        ok: false,
        packageName,
        appName,
        error: xmlErr,
      };
    }
  }

  if (activeBuildCount >= MAX_CONCURRENT_BUILDS) {
    return {
      ok: false,
      packageName,
      appName,
      error: 'Android build queue is busy. Please retry in a few seconds.',
    };
  }

  activeBuildCount++;
  let tmpDir: string | null = null;

  try {
    const sdk = await getAndroidSdkStatus();
    if (
      !sdk.available ||
      !sdk.sdkRoot ||
      !sdk.platform ||
      !sdk.tools.javac ||
      !sdk.tools.aapt2 ||
      !sdk.tools.aapt ||
      !sdk.tools.d8 ||
      !sdk.tools.zipalign ||
      !sdk.tools.apksigner
    ) {
      return {
        ok: false,
        packageName,
        appName,
        error: 'Android SDK build tools are not installed on the server.',
      };
    }

    const androidJar = path.join(sdk.sdkRoot, 'platforms', sdk.platform, 'android.jar');
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'altroxx-apk-'));
    const resDir = path.join(tmpDir, 'res');
    const valuesDir = path.join(resDir, 'values');
    const layoutDir = path.join(resDir, 'layout');
    const genDir = path.join(tmpDir, 'gen');
    const objDir = path.join(tmpDir, 'obj');
    const pkgPath = packageName.replace(/\./g, path.sep);
    const srcPkgDir = path.join(tmpDir, 'src', pkgPath);

    await Promise.all([
      fs.mkdir(valuesDir, { recursive: true }),
      fs.mkdir(layoutDir, { recursive: true }),
      fs.mkdir(genDir, { recursive: true }),
      fs.mkdir(objDir, { recursive: true }),
      fs.mkdir(srcPkgDir, { recursive: true }),
    ]);

    const stripFences = (raw: string) =>
      raw
        .trim()
        .replace(/^```[a-z0-9_-]*\s*\n?/i, '')
        .replace(/\n?```\s*$/i, '')
        .trim();

    const manifestContent =
      stripFences(input.manifestXml || '') ||
      buildDefaultManifest(packageName, appName, minSdk, targetSdk, versionCode, versionName);
    const stringsContent = stripFences(input.stringsXml || '') || buildDefaultStrings(appName);
    let layoutContent = stripFences(input.layoutXml || '') || buildDefaultLayout(appName);
    if (!/xmlns:android\s*=/.test(layoutContent)) {
      layoutContent = layoutContent.replace(
        /<([A-Za-z0-9_.]+)([\s>])/,
        '<$1 xmlns:android="http://schemas.android.com/apk/res/android"$2'
      );
    }
    if (!/android:fitsSystemWindows\s*=/.test(layoutContent)) {
      layoutContent = layoutContent.replace(
        /<([A-Za-z0-9_.]+)([\s>])/,
        '<$1 android:fitsSystemWindows="true"$2'
      );
    }

    let javaSource = stripFences(input.javaSource);
    if (!/^\s*package\s+[a-z0-9_.]+;/m.test(javaSource)) {
      javaSource = `package ${packageName};\n\n${javaSource}`;
    } else {
      javaSource = javaSource.replace(
        /^\s*package\s+[a-z0-9_.]+;/m,
        `package ${packageName};`
      );
    }
    if (!/\bclass\s+MainActivity\b/.test(javaSource)) {
      javaSource = javaSource.replace(
        /\bpublic\s+class\s+[A-Za-z_][A-Za-z0-9_]*/,
        'public class MainActivity'
      );
    }
    // Remove foreign generated R imports (e.g. from an earlier package name), keeping android.R intact
    javaSource = javaSource.replace(/^\s*import\s+(?!android\.R;)[a-z0-9_.]+\.R;\s*\n?/gm, '');
    if (/\bR\.(layout|id|string|drawable|color)\b/.test(javaSource)) {
      javaSource = javaSource.replace(
        /(^\s*package\s+[a-z0-9_.]+;\s*)/m,
        `$1\nimport ${packageName}.R;\n`
      );
    }

    const manifestPath = path.join(tmpDir, 'AndroidManifest.xml');
    const mainJavaPath = path.join(srcPkgDir, 'MainActivity.java');
    const compiledResZip = path.join(tmpDir, 'res.zip');
    const unalignedApk = path.join(tmpDir, 'app-unaligned.apk');
    const alignedApk = path.join(tmpDir, 'app-aligned.apk');
    const signedApk = path.join(tmpDir, 'app-debug.apk');

    await Promise.all([
      fs.writeFile(manifestPath, manifestContent, 'utf8'),
      fs.writeFile(path.join(valuesDir, 'strings.xml'), stringsContent, 'utf8'),
      fs.writeFile(path.join(layoutDir, 'activity_main.xml'), layoutContent, 'utf8'),
      fs.writeFile(mainJavaPath, javaSource, 'utf8'),
    ]);

    const buildDir = tmpDir;
    const runStep = async (cmd: string, args: string[], cwd = buildDir) => {
      try {
        return await execFileAsync(cmd, args, {
          cwd,
          timeout: 30000,
          signal: input.signal,
          maxBuffer: 4 * 1024 * 1024,
        });
      } catch (err: unknown) {
        const execErr = err as { stderr?: string; stdout?: string; message?: string };
        const details = [execErr.stderr, execErr.stdout, execErr.message]
          .filter(Boolean)
          .join('\n')
          .trim();
        throw new Error(details.slice(0, 2000) || `Command failed: ${path.basename(cmd)}`);
      }
    };

    // 1. Compile Android resources with aapt2
    await runStep(sdk.tools.aapt2, [
      'compile',
      '--dir',
      resDir,
      '-o',
      compiledResZip,
    ]);

    // 2. Link resources + manifest and generate R.java
    await runStep(sdk.tools.aapt2, [
      'link',
      '-I',
      androidJar,
      '--manifest',
      manifestPath,
      '--java',
      genDir,
      '-o',
      unalignedApk,
      compiledResZip,
    ]);

    // 3. Compile Java sources (R.java + MainActivity.java)
    const rJavaPath = path.join(genDir, pkgPath, 'R.java');
    const javaFiles = [mainJavaPath];
    if (await fileExists(rJavaPath)) {
      javaFiles.push(rJavaPath);
    }

    await runStep(sdk.tools.javac, [
      '--release',
      '11',
      '-cp',
      androidJar,
      '-d',
      objDir,
      ...javaFiles,
    ]);

    // 4. Collect all compiled .class files and convert to classes.dex with d8
    const collectClassFiles = async (dir: string): Promise<string[]> => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const results: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...(await collectClassFiles(full)));
        } else if (entry.name.endsWith('.class')) {
          results.push(full);
        }
      }
      return results;
    };

    const classFiles = await collectClassFiles(objDir);
    if (classFiles.length === 0) {
      return {
        ok: false,
        packageName,
        appName,
        error: 'No compiled Java classes produced for DEX packaging.',
      };
    }

    await runStep(sdk.tools.d8, [
      '--min-api',
      String(minSdk),
      '--lib',
      androidJar,
      '--output',
      tmpDir,
      ...classFiles,
    ]);

    // 5. Add classes*.dex into unaligned APK
    const tmpEntries = await fs.readdir(tmpDir);
    const dexFiles = tmpEntries.filter((f) => /^classes\d*\.dex$/.test(f)).sort();
    if (dexFiles.length === 0) {
      return {
        ok: false,
        packageName,
        appName,
        error: 'DEX compiler did not produce classes.dex.',
      };
    }
    await runStep(sdk.tools.aapt, ['add', unalignedApk, ...dexFiles], tmpDir);

    // 6. Align APK
    await runStep(sdk.tools.zipalign, ['-f', '-p', '4', unalignedApk, alignedApk]);

    // 7. Sign APK with debug keystore
    const keystorePath = await ensureDebugKeystore(sdk.sdkRoot);
    await runStep(sdk.tools.apksigner, [
      'sign',
      '--ks',
      keystorePath,
      '--ks-pass',
      'pass:android',
      '--key-pass',
      'pass:android',
      '--ks-key-alias',
      'androiddebugkey',
      '--out',
      signedApk,
      alignedApk,
    ]);

    // 8. Verify APK signature + dump badging
    let verified = false;
    try {
      await runStep(sdk.tools.apksigner, ['verify', signedApk]);
      verified = true;
    } catch {
      verified = false;
    }

    let badgingSummary = '';
    try {
      const { stdout } = await runStep(sdk.tools.aapt2, ['dump', 'badging', signedApk]);
      badgingSummary = stdout.split('\n').slice(0, 4).join(' | ');
    } catch {
      badgingSummary = '';
    }

    const apkBuffer = await fs.readFile(signedApk);
    const slug =
      appName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'altroxx-app';
    const fileName = `${slug}-debug.apk`;
    const artifactId = storeApkArtifact(fileName, apkBuffer);

    return {
      ok: true,
      artifactId,
      downloadPath: `/api/android/apk/${artifactId}`,
      fileName,
      packageName,
      appName,
      sizeBytes: apkBuffer.length,
      verified,
      buildTimeMs: Date.now() - start,
      badgingSummary,
    };
  } catch (err) {
    return {
      ok: false,
      packageName,
      appName,
      buildTimeMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Android SDK build failed.',
    };
  } finally {
    activeBuildCount = Math.max(0, activeBuildCount - 1);
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
