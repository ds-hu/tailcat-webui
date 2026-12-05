import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {
  defaultStateDir,
  findKnownTailcat,
  knownTailcatPaths,
  tailcatKeyPath,
  userConfigDir,
} from '../src/paths.js';

const HOME = path.resolve('/home/example');

test('userConfigDir mirrors Go on macOS, Windows, and Linux', () => {
  assert.equal(userConfigDir('darwin', {}, HOME), path.join(HOME, 'Library', 'Application Support'));
  const appData = path.resolve('/appdata');
  assert.equal(userConfigDir('win32', { APPDATA: appData }, HOME), appData);
  const xdg = path.resolve('/xdg');
  assert.equal(userConfigDir('linux', { XDG_CONFIG_HOME: xdg }, HOME), xdg);
  assert.equal(userConfigDir('linux', {}, HOME), path.join(HOME, '.config'));
});

test('defaultStateDir lives under the platform config root', () => {
  assert.equal(
    defaultStateDir('linux', { XDG_CONFIG_HOME: path.resolve('/xdg') }, HOME),
    path.join(path.resolve('/xdg'), 'tailcat-webui'),
  );
  assert.equal(
    defaultStateDir('darwin', {}, HOME),
    path.join(HOME, 'Library', 'Application Support', 'tailcat-webui'),
  );
  assert.equal(
    defaultStateDir('win32', { APPDATA: path.resolve('/appdata') }, HOME),
    path.join(path.resolve('/appdata'), 'tailcat-webui'),
  );
});

test('tailcatKeyPath places names under the same config root tailcat uses', () => {
  assert.equal(
    tailcatKeyPath('tailcat-webui', 'darwin', {}, HOME),
    path.join(HOME, 'Library', 'Application Support', 'tailcat', 'keys', 'tailcat-webui.private.json'),
  );
  assert.equal(
    tailcatKeyPath('tailcat-webui', 'win32', { APPDATA: path.resolve('/appdata') }, HOME),
    path.join(path.resolve('/appdata'), 'tailcat', 'keys', 'tailcat-webui.private.json'),
  );
  assert.equal(
    tailcatKeyPath('tailcat-webui', 'linux', { XDG_CONFIG_HOME: path.resolve('/xdg') }, HOME),
    path.join(path.resolve('/xdg'), 'tailcat', 'keys', 'tailcat-webui.private.json'),
  );
});

test('tailcatKeyPath treats slash and backslash values as paths from home', () => {
  assert.equal(tailcatKeyPath('keys/custom', 'linux', {}, HOME), path.resolve(HOME, 'keys/custom'));
  assert.equal(tailcatKeyPath('keys\\custom', 'win32', {}, HOME), path.resolve(HOME, 'keys\\custom'));
});

test('known package-manager locations are platform-specific', () => {
  assert.deepEqual(knownTailcatPaths('darwin'), ['/opt/homebrew/bin/tailcat', '/usr/local/bin/tailcat']);
  assert.equal(knownTailcatPaths('linux').includes('/usr/local/bin/tailcat'), true);
  assert.equal(knownTailcatPaths('linux').includes('/snap/bin/tailcat'), true);
  assert.deepEqual(knownTailcatPaths('win32'), []);
  assert.deepEqual(knownTailcatPaths('freebsd'), []);
});

test('findKnownTailcat returns a path or null without throwing', () => {
  const found = findKnownTailcat('linux');
  assert.equal(found === null || typeof found === 'string', true);
});
