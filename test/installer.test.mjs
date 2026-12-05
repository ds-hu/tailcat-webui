import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  MANUAL_INSTALL_URL,
  MIN_TAILCAT_VERSION,
  TAILCAT_VERSION,
  TailcatInstaller,
  parseChecksums,
  platformSpec,
  versionAtLeast,
  versionParts,
} from '../src/installer.js';
import {
  createCollectedHandle,
  createFakeRuntime,
  withTempDir,
} from './helpers/fake-runtime.mjs';

const ARCHIVE = Buffer.from('not really a tailcat archive, but bytes are bytes');
const ARCHIVE_SHA256 = crypto.createHash('sha256').update(ARCHIVE).digest('hex');
const LINUX_ASSET = `tailcat_${TAILCAT_VERSION}_linux_amd64.tar.gz`;

/**
 * @param {string} dir - state root.
 * @returns {object} installer paths.
 */
function installerPaths(dir) {
  return {
    dataDir: dir,
    binaryDir: path.join(dir, 'bin'),
    binaryPath: path.join(dir, 'bin', 'tailcat'),
    stagingRoot: path.join(dir, '.install'),
  };
}

/**
 * A fetch stub that serves a checksum manifest and the fake archive.
 * @param {{checksums?: string, archive?: Buffer, status?: number}} [script] - responses.
 */
function fakeFetch(script = {}) {
  const calls = [];
  const archive = script.archive ?? ARCHIVE;
  const checksums = script.checksums ?? `${ARCHIVE_SHA256}  ${LINUX_ASSET}\n`;
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (script.status !== undefined && script.status !== 200) {
      return new Response('nope', { status: script.status });
    }
    if (String(url).endsWith('/checksums.txt')) {
      return new Response(checksums, { status: 200, headers: { 'content-length': String(checksums.length) } });
    }
    return new Response(archive, { status: 200, headers: { 'content-length': String(archive.length) } });
  };
  return { fetchImpl, calls };
}

/**
 * A runtime that extracts the archive with a fake tar and answers the version
 * probe, so the full install pipeline runs offline.
 * @param {{version?: string}} [options] - probe answer.
 */
function createArchiveRuntime(options = {}) {
  const version = options.version ?? 'v0.8.0';
  return createFakeRuntime({
    resolveExecutable: async (name) => {
      if (name === 'tar') return '/usr/bin/tar';
      throw new Error(`fake runtime: no ${name}`);
    },
    spawn: (spec) => {
      const argv = spec.argv;
      if (argv[0] === '/usr/bin/tar') {
        const destination = argv[argv.length - 1];
        fs.writeFileSync(path.join(destination, 'tailcat'), '#!/bin/sh\necho tailcat version\n', { mode: 0o755 });
        return createCollectedHandle({ stdout: '' });
      }
      if (argv[1] === 'version') {
        return createCollectedHandle({ stdout: `tailcat version ${version}\n` });
      }
      throw new Error(`fake runtime: unexpected spawn ${argv.join(' ')}`);
    },
  });
}

test('platformSpec maps every upstream static archive and the Homebrew targets', () => {
  const linuxX64 = platformSpec('linux', 'x64');
  assert.equal(linuxX64.kind, 'archive');
  assert.equal(linuxX64.asset, `tailcat_${TAILCAT_VERSION}_linux_amd64.tar.gz`);
  assert.equal(linuxX64.source, 'upstream');
  assert.equal(linuxX64.binary, 'tailcat');
  assert.equal(linuxX64.checksumsUrl, linuxX64.assetUrl.replace(LINUX_ASSET, 'checksums.txt'));

  assert.equal(platformSpec('linux', 'arm64').asset, `tailcat_${TAILCAT_VERSION}_linux_arm64.tar.gz`);
  assert.equal(platformSpec('linux', 'arm').asset, `tailcat_${TAILCAT_VERSION}_linux_armv7.tar.gz`);

  const windowsX64 = platformSpec('win32', 'x64');
  assert.equal(windowsX64.asset, `tailcat_${TAILCAT_VERSION}_windows_amd64.zip`);
  assert.equal(windowsX64.binary, 'tailcat.exe');
  assert.equal(windowsX64.format, 'zip');
  assert.equal(platformSpec('win32', 'arm64').asset, `tailcat_${TAILCAT_VERSION}_windows_arm64.zip`);

  const macArm = platformSpec('darwin', 'arm64');
  assert.equal(macArm.kind, 'brew');
  assert.equal(macArm.command, 'brew install tailcat');
  assert.equal(platformSpec('darwin', 'x64').kind, 'brew');
});

test('platformSpec leaves unknown systems on the manual-install path', () => {
  assert.equal(platformSpec('freebsd', 'x64').kind, 'unsupported');
  assert.equal(platformSpec('linux', 's390x').kind, 'unsupported');
  assert.equal(MANUAL_INSTALL_URL.startsWith('https://'), true);
});

test('parseChecksums accepts the upstream manifest format and ignores noise', () => {
  const checksums = parseChecksums(
    [
      '46a243659c28249f42702ecad4af136a388d5c8f7a77a7eaaa77f98495d5ba61  tailcat_0.8.0_linux_amd64.tar.gz',
      '55d8c33f474fb2ecac31bc433ab9d713844e2bf80605737b1de9448ada747243 *tailcat_0.8.0_windows_amd64.zip',
      '',
      'not a checksum line',
      '0000000000000000000000000000000000000000000000000000000000000000  duplicate.txt',
      'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF  duplicate.txt',
    ].join('\n'),
  );
  assert.equal(
    checksums.get('tailcat_0.8.0_linux_amd64.tar.gz'),
    '46a243659c28249f42702ecad4af136a388d5c8f7a77a7eaaa77f98495d5ba61',
  );
  assert.equal(
    checksums.get('tailcat_0.8.0_windows_amd64.zip'),
    '55d8c33f474fb2ecac31bc433ab9d713844e2bf80605737b1de9448ada747243',
  );
  assert.equal(checksums.get('duplicate.txt'), 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');
  assert.equal(checksums.size, 3);
});

test('versionAtLeast enforces the documented minimum', () => {
  assert.deepEqual(versionParts('v0.8.0'), [0, 8, 0]);
  assert.equal(versionAtLeast('v0.8.0', MIN_TAILCAT_VERSION), true);
  assert.equal(versionAtLeast('v0.8.1', MIN_TAILCAT_VERSION), true);
  assert.equal(versionAtLeast('v0.10.0', MIN_TAILCAT_VERSION), true);
  assert.equal(versionAtLeast('v0.7.9', MIN_TAILCAT_VERSION), false);
  assert.equal(versionAtLeast('tailcat version v0.7.0', MIN_TAILCAT_VERSION), false);
  assert.equal(versionAtLeast(null, MIN_TAILCAT_VERSION), false);
});

test('detectSystem reports a missing tailcat without throwing', async () => {
  const installer = new TailcatInstaller({
    platform: 'linux',
    arch: 'x64',
    requestedBinary: '/nonexistent/tailcat',
    resolveExecutable: async () => {
      throw new Error('not found');
    },
  });
  const system = await installer.detectSystem();
  assert.equal(system.status, 'missing');
  assert.equal(system.path, null);
});

test('detectSystem reports a found tailcat and marks an old one incompatible', async () => {
  const modern = new TailcatInstaller({
    platform: 'darwin',
    arch: 'arm64',
    resolveExecutable: async () => '/opt/homebrew/bin/tailcat',
    runCommand: async () => ({ stdout: 'tailcat version v0.8.0\n', stderr: '', exitCode: 0 }),
  });
  const found = await modern.detectSystem();
  assert.equal(found.status, 'found');
  assert.equal(found.path, '/opt/homebrew/bin/tailcat');
  assert.equal(found.version, 'v0.8.0');
  assert.equal(found.compatible, true);

  const old = new TailcatInstaller({
    platform: 'linux',
    arch: 'x64',
    resolveExecutable: async () => '/usr/bin/tailcat',
    runCommand: async () => ({ stdout: 'tailcat version v0.7.0\n', stderr: '', exitCode: 0 }),
  });
  assert.equal((await old.detectSystem()).compatible, false);
});

test('a successful install downloads, verifies, extracts, and replaces the binary', async () => {
  await withTempDir(async (dir) => {
    const paths = installerPaths(dir);
    const { fetchImpl, calls } = fakeFetch();
    const runtime = createArchiveRuntime();
    const installer = new TailcatInstaller({
      platform: 'linux',
      arch: 'x64',
      paths,
      runtime,
      fetchImpl,
      releaseTag: 'v0.1.0',
      requestedBinary: '/usr/bin/tailcat',
    });

    const snapshot = await installer.install({ force: true });
    assert.equal(snapshot.installed, true);
    assert.equal(snapshot.installedVersion, 'v0.8.0');
    assert.equal(snapshot.source, 'upstream');
    assert.equal(snapshot.phase, 'done');
    assert.equal(snapshot.busy, false);
    assert.equal(calls.length, 2, 'one manifest fetch and one archive fetch');

    assert.equal(fs.existsSync(paths.binaryPath), true);
    const metadata = JSON.parse(fs.readFileSync(path.join(paths.binaryDir, 'tailcat.json'), 'utf8'));
    assert.equal(metadata.version, 'v0.8.0');
    assert.equal(metadata.source, 'upstream');
    assert.equal(metadata.checksum, ARCHIVE_SHA256);
    assert.equal(installer.hasInstalled(), true);
  });
});

test('an archive whose checksum does not match is refused', async () => {
  await withTempDir(async (dir) => {
    const paths = installerPaths(dir);
    const { fetchImpl } = fakeFetch({ checksums: `${'0'.repeat(64)}  ${LINUX_ASSET}\n` });
    const installer = new TailcatInstaller({
      platform: 'linux',
      arch: 'x64',
      paths,
      runtime: createArchiveRuntime(),
      fetchImpl,
      requestedBinary: '/usr/bin/tailcat',
    });

    await assert.rejects(installer.install({ force: true }), (error) => {
      assert.equal(error.code, 'tailcat-checksum-mismatch');
      assert.equal(error.status, 502);
      return true;
    });
    assert.equal(fs.existsSync(paths.binaryPath), false);
  });
});

test('a manifest without the release asset, or an unavailable manifest, is refused', async () => {
  await withTempDir(async (dir) => {
    const installer = new TailcatInstaller({
      platform: 'linux',
      arch: 'x64',
      paths: installerPaths(dir),
      runtime: createArchiveRuntime(),
      fetchImpl: fakeFetch({ checksums: `${'0'.repeat(64)}  other.tar.gz\n` }).fetchImpl,
      requestedBinary: '/usr/bin/tailcat',
    });
    await assert.rejects(installer.install({ force: true }), (error) => {
      assert.equal(error.code, 'tailcat-checksum-missing');
      assert.match(error.message, /do not list/);
      return true;
    });

    const unavailable = new TailcatInstaller({
      platform: 'linux',
      arch: 'x64',
      paths: installerPaths(path.join(dir, 'second')),
      runtime: createArchiveRuntime(),
      fetchImpl: fakeFetch({ status: 404 }).fetchImpl,
      requestedBinary: '/usr/bin/tailcat',
    });
    await assert.rejects(unavailable.install({ force: true }), (error) => {
      assert.equal(error.code, 'tailcat-checksum-missing');
      return true;
    });
  });
});

test('an install refuses to replace a binary that reports an old version', async () => {
  await withTempDir(async (dir) => {
    const paths = installerPaths(dir);
    const installer = new TailcatInstaller({
      platform: 'linux',
      arch: 'x64',
      paths,
      runtime: createArchiveRuntime({ version: 'v0.7.0' }),
      fetchImpl: fakeFetch().fetchImpl,
      requestedBinary: '/usr/bin/tailcat',
    });

    await assert.rejects(installer.install({ force: true }), (error) => {
      assert.equal(error.code, 'tailcat-version-too-old');
      return true;
    });
    assert.equal(fs.existsSync(paths.binaryPath), false);
  });
});

test('an install reports an unsupported platform or a disabled installer', async () => {
  await withTempDir(async (dir) => {
    const unsupported = new TailcatInstaller({ platform: 'freebsd', arch: 'x64', paths: installerPaths(dir) });
    await assert.rejects(unsupported.install({ force: true }), (error) => {
      assert.equal(error.code, 'tailcat-platform-unsupported');
      assert.equal(error.status, 400);
      return true;
    });

    const disabled = new TailcatInstaller({
      platform: 'linux',
      arch: 'x64',
      paths: installerPaths(dir),
      enabled: false,
    });
    await assert.rejects(disabled.install({ force: true }), (error) => {
      assert.equal(error.code, 'tailcat-platform-unsupported');
      return true;
    });
  });
});

test('a second install returns the existing managed copy without touching the network', async () => {
  await withTempDir(async (dir) => {
    const paths = installerPaths(dir);
    fs.mkdirSync(paths.binaryDir, { recursive: true });
    fs.writeFileSync(paths.binaryPath, '#!/bin/sh\n', { mode: 0o755 });
    fs.writeFileSync(
      path.join(paths.binaryDir, 'tailcat.json'),
      JSON.stringify({ version: 'v0.8.0', source: 'upstream', installedAt: '2026-12-05T00:00:00.000Z' }),
    );
    const { fetchImpl, calls } = fakeFetch();
    const installer = new TailcatInstaller({
      platform: 'linux',
      arch: 'x64',
      paths,
      fetchImpl,
      requestedBinary: '/usr/bin/tailcat',
    });

    const snapshot = await installer.install();
    assert.equal(snapshot.installed, true);
    assert.equal(snapshot.installedVersion, 'v0.8.0');
    assert.equal(calls.length, 0, 'an existing managed copy needs no download');
  });
});

test('the Homebrew path installs through brew and records the prefix binary', async () => {
  await withTempDir(async (dir) => {
    const paths = installerPaths(dir);
    const prefix = path.join(dir, 'homebrew', 'Cellar', 'tailcat', '0.8.0');
    const prefixBinary = path.join(prefix, 'bin', 'tailcat');
    const runtime = createFakeRuntime({
      resolveExecutable: async (name) => {
        if (name === 'brew') return '/opt/homebrew/bin/brew';
        throw new Error(`fake runtime: no ${name}`);
      },
      spawn: (spec) => {
        const argv = spec.argv;
        if (argv[0] === '/opt/homebrew/bin/brew') {
          if (argv.includes('--prefix')) return createCollectedHandle({ stdout: `${prefix}\n` });
          if (argv.includes('install')) {
            fs.mkdirSync(path.dirname(prefixBinary), { recursive: true });
            fs.writeFileSync(prefixBinary, '#!/bin/sh\n', { mode: 0o755 });
            return createCollectedHandle({ stdout: '' });
          }
          return createCollectedHandle({ stdout: '' });
        }
        if (argv[1] === 'version') return createCollectedHandle({ stdout: 'tailcat version v0.8.0\n' });
        throw new Error(`fake runtime: unexpected spawn ${argv.join(' ')}`);
      },
    });
    const installer = new TailcatInstaller({
      platform: 'darwin',
      arch: 'arm64',
      paths,
      runtime,
      requestedBinary: 'tailcat',
    });

    const snapshot = await installer.install({ force: true });
    assert.equal(snapshot.source, 'homebrew');
    assert.equal(snapshot.installedVersion, 'v0.8.0');
    assert.equal(fs.existsSync(paths.binaryPath), true);
    const metadata = JSON.parse(fs.readFileSync(path.join(paths.binaryDir, 'tailcat.json'), 'utf8'));
    assert.equal(metadata.source, 'homebrew');
  });
});
