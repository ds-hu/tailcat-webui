import path from 'node:path';
import { configView, resolveConfig } from './config.js';
import { createFileDeviceStore } from './devices.js';
import { RemoteAccessError, errorMessage } from './errors.js';
import { TailcatInstaller } from './installer.js';
import { buildForwardCommand } from './parse.js';
import { createFilePreferenceStore } from './preferences.js';
import { qrMatrix } from './qr.js';
import { relayView } from './relay.js';
import { createNodeRuntime } from './runtime/node.js';
import {
  effectiveSettings as resolveEffectiveSettings,
  mergeSettings,
  normalizeSettingsPatch,
  settingsNeedRestart,
  settingsSources,
  validateEffectiveSettings,
} from './settings.js';
import { TailcatSupervisor } from './supervisor.js';

/** Local port the client browser binds when forwarding the tunnel. */
const DEFAULT_LOCAL_PORT = 18_080;

/** A logger that drops messages, so an embedded manager stays quiet by default. */
const SILENT_LOGGER = Object.freeze({ info() {}, warn() {}, debug() {} });

/**
 * Owns the supervisor, the stores, and the installer for one tunnel instance,
 * and exposes the read model and the operations the interface calls. Mutating
 * operations are serialized so two clicks cannot start two tailcat processes.
 */
export class TailcatManager {
  /**
   * @param {object} options - manager options.
   * @param {unknown} options.config - raw or resolved config.
   * @param {string} options.stateDir - parent for preferences, devices, and the managed binary.
   * @param {{info: Function, warn: Function, debug?: Function}} [options.logger] - logger.
   * @param {object} [options.runtime] - process adapter; defaults to the Node adapter.
   * @param {object} [options.preferences] - custom preference store.
   * @param {object} [options.devices] - custom allow-list store.
   * @param {{targets: () => string[], reservedPorts?: () => number[], ready?: () => Promise<void>, validate?: (settings: object) => void, label?: string}} options.serve - tunnel targets and hooks.
   * @param {{virtualPort?: () => number | null, localPort?: number}} [options.pairing] - ticket facts.
   * @param {{enabled?: boolean, installDir?: string, releaseTag?: string, paths?: {dataDir?: string, binaryDir?: string, binaryPath?: string, stagingRoot?: string}}} [options.installer] - managed installer options.
   * @param {string} [options.clientForwardHint] - extra text a caller may show next to the command.
   */
  constructor(options = {}) {
    if (typeof options.stateDir !== 'string' || options.stateDir.trim() === '') {
      throw new Error('createTailcatManager: stateDir is required.');
    }
    if (!options.serve || typeof options.serve.targets !== 'function') {
      throw new Error('createTailcatManager: serve.targets is required.');
    }
    this.stateDir = path.resolve(options.stateDir);
    this.logger = options.logger ?? SILENT_LOGGER;
    this.runtime = options.runtime ?? createNodeRuntime();
    this.serve = options.serve;
    this.clientForwardHint = typeof options.clientForwardHint === 'string' ? options.clientForwardHint : null;

    this.config = resolveConfig(options.config, { reservedPorts: this.reservedPorts() });
    this.preferences = options.preferences ?? createFilePreferenceStore({ dir: this.stateDir, logger: this.logger });
    this.devices = options.devices ?? createFileDeviceStore({ dir: this.stateDir, logger: this.logger });

    const installerOptions = options.installer && typeof options.installer === 'object' ? options.installer : {};
    const installDir = installerOptions.installDir ?? path.join(this.stateDir, 'bin');
    const pathOverrides = installerOptions.paths && typeof installerOptions.paths === 'object' ? installerOptions.paths : {};
    const dataDir = pathOverrides.dataDir ?? path.dirname(installDir);
    const binaryDir = pathOverrides.binaryDir ?? installDir;
    const binaryPath =
      pathOverrides.binaryPath ?? path.join(binaryDir, process.platform === 'win32' ? 'tailcat.exe' : 'tailcat');
    this.installer = new TailcatInstaller({
      logger: this.logger,
      runtime: this.runtime,
      releaseTag: installerOptions.releaseTag ?? 'v0.0.0',
      requestedBinary: this.config.binaryPath,
      enabled: installerOptions.enabled !== false,
      paths: {
        dataDir,
        binaryDir,
        binaryPath,
        stagingRoot: pathOverrides.stagingRoot ?? path.join(dataDir, '.install'),
      },
      fetchImpl: installerOptions.fetchImpl,
      resolveExecutable: installerOptions.resolveExecutable,
      runCommand: installerOptions.runCommand,
      platform: installerOptions.platform,
      arch: installerOptions.arch,
    });

    this.tailcat = new TailcatSupervisor({
      config: this.config,
      logger: this.logger,
      runtime: this.runtime,
      devices: this.devices,
      installer: this.installer,
      derpMapUrl: () => this.effectiveDerpMapUrl(),
      settings: () => this.effectiveSettings(),
      targets: () => this.readServeTargets(),
      label: typeof this.serve.label === 'string' ? this.serve.label : undefined,
    });

    const pairing = options.pairing && typeof options.pairing === 'object' ? options.pairing : {};
    this.pairingOptions = pairing;
    this.localPort =
      Number.isInteger(pairing.localPort) && pairing.localPort >= 1 && pairing.localPort <= 65535
        ? pairing.localPort
        : DEFAULT_LOCAL_PORT;

    this.ops = Promise.resolve();
    this.activation = null;
    this.activated = false;
    this.disposed = false;
    this.qrCache = null;
  }

  /**
   * Probe tailcat, then optionally start the tunnel. A failed start is logged
   * and reported through the snapshot instead of thrown, because activation is
   * not an operator action and must not fail the caller.
   * @returns {Promise<object>} snapshot.
   */
  activate() {
    if (this.activation) return this.activation;
    this.activation = this.enqueue(() => this.activateInternal()).finally(() => {
      this.activation = null;
    });
    return this.activation;
  }

  /**
   * Start the tunnel with the current settings and allow-list.
   * @returns {Promise<object>} snapshot.
   */
  startTunnel() {
    return this.enqueue(async () => {
      await this.startInternal();
      return this.snapshot();
    });
  }

  /**
   * Stop the tunnel.
   * @returns {Promise<object>} snapshot.
   */
  stopTunnel() {
    return this.enqueue(async () => {
      await this.tailcat.stop();
      return this.snapshot();
    });
  }

  /**
   * Restart the tunnel with the current settings and allow-list.
   * @returns {Promise<object>} snapshot.
   */
  restartTunnel() {
    return this.enqueue(async () => {
      await this.ensureReady();
      await this.installer.detectSystem();
      await this.tailcat.restart();
      return this.snapshot();
    });
  }

  /**
   * Replace the tailcat address and wait until the new server is online. An
   * optional region patch is saved first, because a region only matters at
   * key-generation time; saving it does not restart the tunnel on its own.
   * @param {{regionMode?: string, regionValue?: string}} [region] - region patch.
   * @returns {Promise<object>} snapshot.
   */
  rotateAddress(region) {
    return this.enqueue(async () => {
      const settings = this.effectiveSettings();
      if (region && typeof region === 'object') {
        if (settings.addressMode === 'ephemeral') {
          throw new RemoteAccessError(
            'invalid-settings',
            'An ephemeral key has no region to pin; switch to the stable key first.',
            400,
          );
        }
        const patch = {};
        if (region.regionMode !== undefined) patch.regionMode = region.regionMode;
        if (region.regionValue !== undefined) patch.regionValue = region.regionValue;
        if (Object.keys(patch).length > 0) {
          const normalized = normalizeSettingsPatch(patch);
          const next = resolveEffectiveSettings(this.config, mergeSettings(this.preferences.snapshot().settings, normalized));
          this.validateSettings(next);
          this.preferences.setSettings(patch);
        }
      }
      await this.ensureReady();
      await this.installer.detectSystem();
      await this.tailcat.rotate();
      return this.snapshot();
    });
  }

  /**
   * Persist a settings patch and apply it. Fields tailcat reads only at spawn
   * time restart a running tunnel; the previous overrides are restored if the
   * new settings cannot come online. Region fields are saved without a restart
   * because they are only read by the next explicit rotation.
   * @param {unknown} patch - partial settings from the interface.
   * @returns {Promise<object>} snapshot.
   */
  saveSettings(patch) {
    return this.enqueue(async () => {
      const overrides = this.preferences.snapshot().settings;
      const before = this.effectiveSettings();
      const normalized = normalizeSettingsPatch(patch);
      const nextOverrides = mergeSettings(overrides, normalized);
      const after = resolveEffectiveSettings(this.config, nextOverrides);
      this.validateSettings(after);
      if (JSON.stringify(before) === JSON.stringify(after)) return this.snapshot();

      this.preferences.setSettings(patch);
      const wasRunning = this.tailcat.desired || Boolean(this.tailcat.handle);
      if (!wasRunning || !settingsNeedRestart(before, after) || this.disposed) return this.snapshot();

      try {
        await this.ensureReady();
        await this.installer.detectSystem();
        await this.tailcat.restart();
        if (!(await this.tailcat.waitForOnline(30_000))) {
          throw new RemoteAccessError(
            'settings-start-failed',
            'tailcat did not come online with the new settings. The previous settings were restored.',
            502,
          );
        }
        return this.snapshot();
      } catch (error) {
        this.logger.warn(`tailcat-webui: settings did not apply: ${errorMessage(error)}`);
        try {
          this.restoreSettings(overrides);
        } catch (restoreError) {
          this.logger.warn(`tailcat-webui: could not restore the previous settings: ${errorMessage(restoreError)}`);
        }
        if (!this.disposed) {
          try {
            await this.ensureReady();
            await this.tailcat.restart();
            await this.tailcat.waitForOnline(15_000);
          } catch (restartError) {
            this.logger.warn(
              `tailcat-webui: could not restart with the previous settings: ${errorMessage(restartError)}`,
            );
          }
        }
        if (error instanceof RemoteAccessError) throw error;
        throw new RemoteAccessError(
          'settings-apply-failed',
          `Could not apply the tailcat settings: ${errorMessage(error)}`,
          502,
        );
      }
    });
  }

  /**
   * Replace the device allow-list. Persisting the list is the primary
   * operation; a running tunnel is restarted so tailcat applies it. A restart
   * failure leaves the saved list in place and surfaces through the snapshot.
   * @param {string[]} allow - canonical or paste-ready keys.
   * @returns {Promise<object>} snapshot.
   */
  saveDevices(allow) {
    return this.enqueue(async () => {
      this.devices.replace(allow);
      if (this.tailcat.desired || this.tailcat.handle) {
        try {
          await this.installer.detectSystem();
          await this.tailcat.restart();
        } catch (error) {
          this.logger.warn(`tailcat-webui: allow-list saved but tailcat did not restart: ${errorMessage(error)}`);
        }
      }
      return this.snapshot();
    });
  }

  /**
   * Save the optional DERP map URL and apply it to a running tunnel. The key is
   * never regenerated: a stable saved key keeps the same address, and the new
   * map must contain that key's region. A restart that cannot come online is
   * rolled back to the previous preference so editing the map cannot silently
   * leave the tunnel down.
   * @param {unknown} mapUrl - absolute HTTP(S) URL; empty restores the config value.
   * @returns {Promise<object>} snapshot.
   */
  saveDerpMapUrl(mapUrl) {
    return this.enqueue(async () => {
      const previousPreference = this.preferences.snapshot().derpMapUrl;
      const previousMapUrl = this.effectiveDerpMapUrl();
      this.preferences.setDerpMapUrl(mapUrl);
      const nextMapUrl = this.effectiveDerpMapUrl();
      if (nextMapUrl === previousMapUrl) return this.snapshot();

      const wasRunning = this.tailcat.desired || Boolean(this.tailcat.handle);
      if (!wasRunning) return this.snapshot();
      try {
        await this.ensureReady();
        await this.installer.detectSystem();
        await this.tailcat.restart();
        if (!(await this.tailcat.waitForOnline(30_000))) {
          throw new RemoteAccessError(
            'derp-map-start-failed',
            'tailcat did not come online with the new DERP map. The previous map was restored; the address was not rotated.',
            502,
          );
        }
        return this.snapshot();
      } catch (error) {
        this.logger.warn(`tailcat-webui: custom DERP map did not apply: ${errorMessage(error)}`);
        try {
          this.preferences.setDerpMapUrl(previousPreference);
        } catch (restoreError) {
          this.logger.warn(`tailcat-webui: could not restore the previous DERP map: ${errorMessage(restoreError)}`);
        }
        if (!this.disposed) {
          try {
            await this.ensureReady();
            await this.tailcat.restart();
            await this.tailcat.waitForOnline(15_000);
          } catch (restartError) {
            this.logger.warn(
              `tailcat-webui: could not restart with the previous DERP map: ${errorMessage(restartError)}`,
            );
          }
        }
        if (error instanceof RemoteAccessError) throw error;
        throw new RemoteAccessError(
          'derp-map-apply-failed',
          `Could not apply the custom DERP map: ${errorMessage(error)}`,
          502,
        );
      }
    });
  }

  /**
   * Install the managed tailcat, then restore the previous desired tunnel
   * state. A user-installed tailcat elsewhere is never modified.
   * @param {{force?: boolean}} [options] - reinstall even when a managed copy exists.
   * @returns {Promise<object>} snapshot.
   */
  installTailcat(options = {}) {
    return this.enqueue(async () => {
      if (this.config.binaryPath !== 'tailcat') {
        throw new RemoteAccessError(
          'tailcat-binary-overridden',
          `binaryPath is set to "${this.config.binaryPath}", so the managed install would not be used. Set binaryPath back to "tailcat" or install there manually.`,
          409,
        );
      }
      if (this.installer.busy) {
        throw new RemoteAccessError('install-busy', 'A tailcat install is already running.', 409);
      }
      await this.installer.detectSystem();
      const wasDesired = this.tailcat.desired || Boolean(this.tailcat.handle);
      if (this.tailcat.handle) await this.tailcat.stop();
      try {
        await this.installer.install({ force: options.force === true });
      } catch (error) {
        if (wasDesired && !this.disposed) {
          try {
            await this.ensureReady();
            await this.tailcat.start();
          } catch (restartError) {
            this.logger.warn(`tailcat-webui: could not restart the previous tailcat: ${errorMessage(restartError)}`);
          }
        }
        throw error;
      }
      this.tailcat.reloadBinary();
      if (wasDesired && !this.disposed) {
        try {
          await this.ensureReady();
          await this.tailcat.start();
        } catch (error) {
          this.logger.warn(`tailcat-webui: installed tailcat but could not start it: ${errorMessage(error)}`);
        }
      }
      return this.snapshot();
    });
  }

  /**
   * Probe for a tailcat installed outside this package without downloading or
   * writing anything.
   * @returns {Promise<object>} detection result.
   */
  detectSystem() {
    return this.installer.detectSystem();
  }

  /**
   * Dispatch one named operation.
   * @param {string} action - action name.
   * @param {object} [payload] - action payload.
   * @returns {Promise<object>} snapshot.
   */
  action(action, payload) {
    const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    switch (action) {
      case 'start':
        return this.startTunnel();
      case 'stop':
        return this.stopTunnel();
      case 'restart':
        return this.restartTunnel();
      case 'rotate':
        return this.rotateAddress(body.region);
      case 'settings':
        return this.saveSettings(body.settings);
      case 'devices':
        return this.saveDevices(body.allow);
      case 'derpMap':
        return this.saveDerpMapUrl(body.derpMapUrl);
      case 'install':
        return this.installTailcat({ force: body.force === true });
      default:
        return Promise.reject(new RemoteAccessError('unknown-action', `Unknown action ${JSON.stringify(action)}.`, 400));
    }
  }

  /**
   * The effective settings, after saved overrides are folded over the config.
   * @param {Record<string, unknown>} [overrides] - raw overrides; defaults to the saved set.
   * @returns {object} effective settings.
   */
  effectiveSettings(overrides) {
    return resolveEffectiveSettings(this.config, overrides ?? this.preferences.snapshot().settings);
  }

  /**
   * The map tailcat should read: the saved override first, then the config,
   * then tailcat's own default.
   * @returns {string} effective DERP map URL, or empty for tailcat's default.
   */
  effectiveDerpMapUrl() {
    const preference = this.preferences.snapshot().derpMapUrl;
    return preference !== '' ? preference : this.config.derpMapUrl;
  }

  /**
   * @returns {number[]} virtual ports the caller keeps for itself.
   */
  reservedPorts() {
    try {
      const value = this.serve?.reservedPorts?.();
      return Array.isArray(value) ? value.filter((port) => Number.isInteger(port)) : [];
    } catch {
      return [];
    }
  }

  /**
   * @returns {string[]} the complete canonical serve mapping list.
   * @throws {Error} when the caller's hook throws.
   */
  readServeTargets() {
    const value = this.serve.targets();
    return Array.isArray(value) ? value.filter((target) => typeof target === 'string' && target !== '') : [];
  }

  /**
   * @returns {object} the complete read model sent to the interface.
   */
  snapshot() {
    const overrides = this.preferences.snapshot().settings;
    const settings = resolveEffectiveSettings(this.config, overrides);
    const tailcat = this.tailcat.snapshot();
    const installer = this.installer.snapshot();
    const devices = this.devices.snapshot();
    const preferences = this.preferences.snapshot();
    const warnings = [
      ...devices.warnings,
      ...preferences.warnings,
      ...(installer.error ? [installer.error] : []),
    ];
    return {
      now: new Date().toISOString(),
      config: configView(this.config),
      settings: { ...settings, sources: settingsSources(this.config, overrides) },
      relay: this.relaySnapshot(),
      tailcat,
      installer,
      devices,
      preferences,
      pairing: this.pairing(tailcat.address),
      warnings,
    };
  }

  /** Stop the child, cancel any install, and wait for the operation queue. */
  async dispose() {
    this.disposed = true;
    this.installer.dispose();
    try {
      await this.ops;
    } catch {
      // A rejected operation already surfaced through its caller.
    }
    await this.tailcat.dispose();
  }

  /** @private */
  async activateInternal() {
    if (this.activated) return this.snapshot();
    this.activated = true;
    try {
      await this.installer.detectSystem();
    } catch (error) {
      this.logger.warn(`tailcat-webui: could not inspect an existing tailcat: ${errorMessage(error)}`);
    }
    if (this.effectiveSettings().autoStart && this.safeTargets().length > 0) {
      try {
        await this.startInternal();
      } catch (error) {
        this.logger.warn(`tailcat-webui: tunnel did not start: ${errorMessage(error)}`);
      }
    }
    return this.snapshot();
  }

  /** @private */
  async startInternal() {
    await this.ensureReady();
    await this.installer.detectSystem();
    await this.tailcat.start();
  }

  /** @private */
  async ensureReady() {
    if (this.serve && typeof this.serve.ready === 'function') await this.serve.ready();
  }

  /**
   * @private
   * @param {object} settings - effective settings to validate.
   */
  validateSettings(settings) {
    validateEffectiveSettings(settings, this.reservedPorts());
    if (typeof this.serve.validate === 'function') {
      try {
        this.serve.validate(settings);
      } catch (error) {
        if (error instanceof RemoteAccessError) throw error;
        throw new RemoteAccessError('invalid-settings', errorMessage(error), 400);
      }
    }
  }

  /**
   * @private
   * @param {Record<string, unknown>} overrides - complete previous override set.
   */
  restoreSettings(overrides) {
    const patch = {};
    for (const key of Object.keys(this.preferences.snapshot().settings)) patch[key] = null;
    for (const [key, value] of Object.entries(overrides ?? {})) patch[key] = value;
    this.preferences.setSettings(patch);
  }

  /**
   * @private
   * @returns {object | null} pairing facts, or null without an address.
   */
  pairing(address) {
    if (!address) return null;
    const port = this.virtualPort();
    if (this.qrCache?.address !== address) {
      try {
        this.qrCache = { address, matrix: qrMatrix(address) };
      } catch (error) {
        this.logger.warn(`tailcat-webui: could not build the pairing QR: ${errorMessage(error)}`);
        this.qrCache = { address, matrix: null };
      }
    }
    const matrix = this.qrCache.matrix;
    return {
      address,
      port,
      localPort: this.localPort,
      command: port === null ? null : buildForwardCommand(address, port, this.localPort),
      qr: matrix === null ? null : { size: matrix.size, rows: matrix.rows },
      targets: this.safeTargets(),
    };
  }

  /** @private */
  virtualPort() {
    try {
      const value = typeof this.pairingOptions.virtualPort === 'function'
        ? this.pairingOptions.virtualPort()
        : this.pairingOptions.virtualPort;
      return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : null;
    } catch {
      return null;
    }
  }

  /** @private */
  safeTargets() {
    try {
      return this.readServeTargets();
    } catch {
      return [];
    }
  }

  /** @private */
  relaySnapshot() {
    const fullAddress = this.effectiveSettings().fullAddress;
    const preference = this.preferences.snapshot().derpMapUrl;
    if (preference !== '') return relayView(preference, 'panel', { fullAddress });
    if (this.config.derpMapUrl !== '') return relayView(this.config.derpMapUrl, 'config', { fullAddress });
    return relayView('', 'default', { fullAddress });
  }

  /**
   * @private
   * @param {() => Promise<unknown>} task - operation.
   * @returns {Promise<unknown>} task result.
   */
  enqueue(task) {
    if (this.disposed) {
      return Promise.reject(new RemoteAccessError('disposed', 'The tunnel runtime is shutting down.', 503));
    }
    const run = this.ops.then(task, task);
    this.ops = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

/**
 * @param {object} options - manager options.
 * @returns {TailcatManager} new manager.
 */
export function createTailcatManager(options = {}) {
  return new TailcatManager(options);
}
