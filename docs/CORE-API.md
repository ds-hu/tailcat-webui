# tailcat-webui 核心 API 契约

本文是 `tailcat-webui` 的公共契约。嵌入方只允许通过这里列出的导出与选项使用它；
`tailcat-webui` **不认识、不引用、不提及任何嵌入方的专有概念**。

包目标：零运行时依赖（只用 Node 内置模块），Node >= 20.19，ESM，直接发布源码，无构建步骤。

## 1. 对外导出（`src/index.js`）

```js
export { createTailcatManager, TailcatManager } from './manager.js';
export { resolveConfig, configView, CONFIG_DEFAULTS, MIN_TAILCAT_VERSION } from './config.js';
export { createFilePreferenceStore } from './preferences.js';
export { createFileDeviceStore } from './devices.js';
export { createNodeRuntime } from './runtime/node.js';
export { RemoteAccessError, errorMessage } from './errors.js';
export { normalizeServeTargets, normalizeServeTarget, serveTargetRow } from './serve-targets.js';
export { buildForwardCommand, buildGenkeyArgs, buildServeArgs, parseAddressLine, parseRegionLine, parseAccessLine, sanitizeLine } from './parse.js';
export { qrMatrix } from './qr.js';
export { tailcatKeyPath, userConfigDir, findKnownTailcat, knownTailcatPaths, defaultStateDir } from './paths.js';
export { TailcatInstaller, TAILCAT_VERSION, TAILCAT_TAG, MANUAL_INSTALL_URL, platformSpec } from './installer.js';
```

`package.json` 导出：

```json
{
  "name": "tailcat-webui",
  "type": "module",
  "main": "src/index.js",
  "exports": {
    ".": "./src/index.js",
    "./core": "./src/index.js",
    "./server": "./src/server.js",
    "./package.json": "./package.json"
  },
  "bin": { "tailcat-webui": "./bin/tailcat-webui.js" }
}
```

## 2. 配置

核心配置只有 tailcat 自身的维度，没有宿主端口/监听方式。

```jsonc
{
  "binaryPath": "tailcat",        // PATH 名或绝对路径
  "keyName": "tailcat-webui",     // 默认键名；嵌入方可传自己的键名
  "addressMode": "stable",        // stable | ephemeral
  "derpMapUrl": "",               // 部署级默认 DERP map；空 = tailcat 默认
  "regionMode": "auto",           // auto | explicit | hosts
  "regionValue": "",
  "psk": true,
  "hybrid": false,
  "fullAddress": false,
  "verbose": false,
  "extraTargets": [],             // canonical "virtual:target" 列表
  "autoStart": true,
  "logAccess": true,
  "restartEnabled": true,
  "maxRestartAttempts": 10,
  "restartBaseDelayMs": 500,
  "restartMaxDelayMs": 30000
}
```

`resolveConfig(input, { reservedPorts = [] } = {})`：容错归一化，任何非法值回退默认值；
`extraTargets` 用 `reservedPorts` 校验后保留合法项（非法项丢弃，不抛）。`configView(config)`
只返回可展示字段（无密钥路径、无地址）。

`CONFIG_DEFAULTS` 是上述默认值的冻结对象。`MIN_TAILCAT_VERSION = '0.8.0'`。

## 3. Manager

```js
const manager = createTailcatManager({
  config,                 // 原始或已 resolve 的配置；内部再 resolveConfig 一次
  stateDir,               // 必填：devices.json / preferences.json / bin/ 的父目录
  logger,                 // 可选：{ info(msg), warn(msg), debug?(msg) }
  runtime,                // 可选：进程适配器，默认 createNodeRuntime()
  preferences,            // 可选：自定义偏好存储（嵌入方可用它保留自己的键）
  devices,                // 可选：自定义白名单存储
  serve: {
    targets: () => string[],        // 必填：完整的 canonical serve 列表；空数组表示没有可服务目标
    reservedPorts: () => number[],  // 可选：额外端口不得使用的虚拟端口
    ready: () => Promise<void>,     // 可选：启动 tailcat 前的就绪钩子（如宿主的端点检查）
    validate: (settings) => void,   // 可选：宿主附加校验（抛 RemoteAccessError）
    label: 'target'                 // 可选：错误文案里的目标称谓，默认 'serve target'
  },
  pairing: {
    virtualPort: () => number | null, // 可选：票根命令使用的虚拟端口；null 则省略命令
    localPort: 18080                  // 可选：客户端本地端口，默认 18080
  },
  installer: {
    enabled: true,                    // 默认 true
    installDir: path.join(stateDir, 'bin'), // 默认
    releaseTag: 'v0.1.0',             // 可选：写入元数据的包版本标签
    paths: { dataDir, binaryDir, binaryPath, stagingRoot } // 可选：完全覆盖安装路径
  },
  clientForwardHint: '…'   // 可选：票根/命令说明的宿主补充文案（独立包不用）
});
```

### 3.1 方法

| 方法 | 行为 |
| --- | --- |
| `activate()` | `installer.detectSystem()`；若 `autoStart` 且 `serve.targets()` 非空则启动隧道。启动失败只记录日志、返回快照，不抛。 |
| `startTunnel()` | 串行：`serve.ready?.()` → `installer.detectSystem()` → `tailcat.start()` → 快照。 |
| `stopTunnel()` | 串行：`tailcat.stop()` → 快照。 |
| `restartTunnel()` | 串行：ready → detectSystem → `tailcat.restart()` → 快照。 |
| `rotateAddress(region?)` | 串行：先保存 region patch（仅 stable 模式；ephemeral 抛 `invalid-settings`）→ ready → detectSystem → `tailcat.rotate()` → 快照。 |
| `saveSettings(patch)` | 串行：归一化 → 合并 → 校验（核心 + `serve.reservedPorts` + `serve.validate`）→ 持久化 → 运行中且字段需要重启时重启并等 30s 上线；失败回滚旧覆盖并重启旧设置。失败抛 `settings-start-failed` / `settings-apply-failed`。 |
| `saveDevices(allow)` | 串行：持久化白名单；运行中则重启（重启失败只告警，白名单保留）。 |
| `saveDerpMapUrl(url)` | 串行：持久化 map 偏好；运行中重启并等上线，失败回滚旧 map 并重启。 |
| `installTailcat({force})` | 串行：`binaryPath` 不是 `tailcat` 时抛 `tailcat-binary-overridden`；停止 → 安装 → 重载可执行文件 → 恢复之前的运行意图。 |
| `detectSystem()` | 只读探测系统 tailcat（不下载、不写文件）。 |
| `action(action, payload)` | 分发表，见 3.4。 |
| `snapshot()` | 同步只读快照，见 3.2。 |
| `dispose()` | 取消安装、停子进程、等操作队列清空。幂等。 |

所有变更操作内部串行（`enqueue`），两个并发请求不会起两个进程；`disposed` 后抛
`RemoteAccessError('disposed', …, 503)`。

### 3.2 `snapshot()` 形状

```jsonc
{
  "now": "2026-12-05T12:00:00.000Z",
  "config": {
    "binaryPath": "tailcat", "keyName": "tailcat-webui", "addressMode": "stable",
    "autoStart": true, "logAccess": true, "restartEnabled": true,
    "maxRestartAttempts": 10, "restartBaseDelayMs": 500, "restartMaxDelayMs": 30000,
    "customDerpMap": false
  },
  "settings": {
    /* 生效值 + */
    "sources": { "addressMode": "config|panel", "...": "..." }
  },
  "relay": {
    "mapUrl": "", "custom": false, "source": "default|config|panel",
    "insecure": false, "fullAddress": false, "needsClientMap": false, "clientEnv": ""
  },
  "tailcat": {
    "phase": "stopped|starting|online|stopping|error",
    "desired": true, "address": "tc…", "keyMode": "saved|ephemeral",
    "keyName": "tailcat-webui", "addressMode": "stable",
    "targets": ["13080:unix:/…/sock"],
    "region": { "id": 304, "name": "Tokyo" },
    "binary": { "requested": "tailcat", "resolved": "/usr/local/bin/tailcat", "source": "path|config|managed", "version": "v0.8.0", "error": null },
    "restarts": 0, "lastError": null, "lastExit": null, "warnings": [],
    "stderrTail": [], "recent": [], "refusals": 0,
    "startedAt": null, "onlineAt": null, "nextRestartAt": null
  },
  "installer": { /* 见 installer.snapshot()，字段与现在一致 */ },
  "devices": { "allow": [], "enforced": false, "count": 0, "file": "…", "updatedAt": null, "warnings": [] },
  "preferences": { "derpMapUrl": "", "settings": {}, "file": "…", "updatedAt": null, "warnings": [], /* 自定义存储可附加字段 */ },
  "pairing": {
    "address": "tc…", "port": 13080, "localPort": 18080,
    "command": "tailcat forward tc… 18080:13080",
    "qr": { "size": 41, "rows": ["100…"] },   // 失败时 null
    "targets": ["13080:unix:/…/sock"]
  },
  "warnings": []   // 顶层聚合：devices.warnings + preferences.warnings + installer.error（可空）
}
```

- `pairing` 在地址为空时是 `null`。
- `pairing.command` 在 `pairing.virtualPort()` 为 null 或地址为空时是 `null`。
- 地址只发给宿主页面；不写进日志。
- `tailcat.endpoint` 是调用方的概念，不由核心输出；嵌入方在包装快照时自行补。

### 3.3 错误

`RemoteAccessError(code, message, status)`，status 默认 500。核心使用的错误码：

`invalid-settings`(400) · `invalid-preference`(400) · `invalid-derp-map-url`(400) ·
`invalid-allow-list`(400) · `tailcat-not-found`(503) · `tailcat-version-too-old`(503) ·
`tailcat-spawn-failed`(503) · `tailcat-command-failed`(502) · `key-not-created`(500) ·
`settings-start-failed`(502) · `settings-apply-failed`(502) · `derp-map-start-failed`(502) ·
`derp-map-apply-failed`(502) · `tailcat-binary-overridden`(409) · `tailcat-platform-unsupported`(400) ·
`tailcat-checksum-missing`(502) · `tailcat-checksum-mismatch`(502) · `tailcat-archive-invalid`(502) ·
`tailcat-brew-missing`(503) · `tailcat-install-aborted`(503) · `install-busy`(409) · `disposed`(503)。
消息用英文，面向操作者；不出现调用方的专有名词。

### 3.4 `action(action, payload)`

`start` · `stop` · `restart` · `rotate`（payload 可有 `region`）· `settings`（`settings` patch）·
`devices`（`allow` 数组）· `derpMap`（`derpMapUrl`）· `install`（`force`）。未知动作抛
`unknown-action`(400)。嵌入方在此之上可加自己的动作（如界面偏好），但不得改核心动作含义。

## 4. 进程适配器（runtime）

```js
/**
 * @typedef {object} ProcRuntime
 * @property {(command: string, env?: Record<string,string>, signal?: AbortSignal) => Promise<string>} resolveExecutable
 * @property {(spec: SpawnSpec) => ProcHandle} spawn
 */

/** SpawnSpec */
{
  argv: string[],
  cwd: string,
  env: Record<string, string>,
  stdio: {
    stdin: 'ignore',
    stdout: 'pipe' | { maxBytes: number },
    stderr: 'pipe' | { maxBytes: number }
  },
  graceMs?: number,
  signal?: AbortSignal
}

/** ProcHandle */
{
  stdout: NodeJS.ReadableStream | null,   // 仅在 stdio=pipe 时非空
  stderr: NodeJS.ReadableStream | null,
  collected: {                            // 仅在 stdio={maxBytes} 时非空
    stdout?: { readFrom(offset: number): { text: string, total?: number } },
    stderr?: { readFrom(offset: number): { text: string, total?: number } }
  },
  done: Promise<{ exitCode: number | null, signal?: string } | { error: Error }>,
  terminate(): void,                      // 优雅终止，graceMs 后升级
  waitForExit(signal?: AbortSignal): Promise<{ exitCode: number | null }>
}
```

- `createNodeRuntime()` 用 `node:child_process` 实现上述语义：`resolveExecutable` 走 PATH +
  绝对路径校验（不执行 shell）；`spawn` 用 `child_process.spawn(argv[0], argv.slice(1))`，
  collected 模式用带 maxBytes 上限的缓冲；`terminate` 先 SIGTERM，`graceMs` 后 SIGKILL；
  Windows 用 `taskkill /T` 或等价手段。
- 嵌入方可以直接把自带的进程适配器作为 runtime 传入（接口与本契约兼容即可）。

## 5. 存储

### 5.1 偏好存储

```js
createFilePreferenceStore({ dir, logger }) -> {
  file,
  snapshot(): { derpMapUrl, settings, file, updatedAt, warnings },
  setDerpMapUrl(url),
  setSettings(patch),
  reload()
}
```

- 文件：`<dir>/preferences.json`，版本 `2`，0600，原子写（临时文件 + rename）。
- 自定义键必须保留（嵌入方自己的键会出现在同一文件里；核心不读不懂，但要原样写回）。
- 损坏/缺字段回退默认并给 warnings，不抛。

### 5.2 白名单存储

```js
createFileDeviceStore({ dir, logger }) -> {
  file,
  snapshot(): { allow, enforced, count, file, updatedAt, warnings },
  replace(list),
  reload()
}
```

- 文件：`<dir>/devices.json`，0600，原子写；接受 `{"allow": [...]}` 或裸数组；
  行首 `#` 注释与空行丢弃；去重保序；非法内容回退空列表 + warning。
- `enforced = allow.length > 0`。

## 6. 模块与文件

| 文件 | 责任 |
| --- | --- |
| `src/index.js` | 公共导出，仅 re-export |
| `src/config.js` | 默认值、容错归一化、`configView` |
| `src/errors.js` | `RemoteAccessError` / `errorMessage` |
| `src/paths.js` | 平台配置/状态目录、tailcat key 路径、已知安装位置、`defaultStateDir()` |
| `src/parse.js` | tailcat stdout/stderr 解析、`buildServeArgs` / `buildGenkeyArgs` / `buildForwardCommand`、日志脱敏 |
| `src/serve-targets.js` | `virtual:target` 归一化、重复/保留端口校验（不依赖宿主） |
| `src/settings.js` | 生效值合并、patch 归一化、`settingsSources`、`settingsNeedRestart`、校验（调用 serve 校验钩子） |
| `src/relay.js` | DERP map URL 归一化、`relayView` |
| `src/qr.js` + `vendor/qrcode.mjs` | 地址 → 矩阵（vendored qrcode-generator，MIT，保留版权头） |
| `src/devices.js` | 白名单文件存储 |
| `src/preferences.js` | 偏好文件存储 |
| `src/supervisor.js` | tailcat `serve` 进程：argv、输出解析、状态、重启退避、地址轮换 |
| `src/installer.js` | 检测系统 tailcat、受管安装（release 下载/校验/解压、Homebrew）、元数据 |
| `src/manager.js` | 门面：串行操作、快照、action 分发 |
| `src/runtime/node.js` | Node 进程适配器 |
| `src/server.js` | 独立 HTTP 服务：REST + 静态资源 |
| `src/cli.js` / `bin/tailcat-webui.js` | 命令行入口 |
| `web/` | 独立包前端（见 docs/DESIGN.md） |

## 7. 独立 HTTP 服务

```js
const app = createTailcatWebui({ config, stateDir, logger, port = 17890, host = '127.0.0.1' });
await app.start();     // 监听成功后再 activate()
app.url                // http://127.0.0.1:17890/
await app.stop();
app.manager            // 供测试/嵌入
```

- 只允许绑定回环地址（`127.0.0.1` / `::1`）；`host` 非回环直接抛错。
- `GET /api/state` → `{ ok: true, ...manager.snapshot(), server: { url, host, port } }`。
- `POST /api/action` → JSON `{ action, ... }`，返回 `{ ok: true, ...snapshot, server }`；
  失败 `{ ok: false, error: { code, message } }` + 对应状态码。
- 静态：`/` → `web/index.html`；`/assets/*` → `web/*`；`/icon.png`（`/icon.svg` 兼容旧路径）；正确 content-type；
  `cache-control: no-store`。禁止目录穿越（解析后必须落在 `web/` 内）。
- 安全（必须实现）：
  - `Host` 必须是回环 host（`127.0.0.1`、`localhost`、`[::1]`）且端口匹配，否则 421。
  - `POST` 必须 `content-type: application/json`、`origin` 为空或与自身同源、
    `x-tailcat-webui: 1` 请求头，否则 403。请求体 ≤ 64 KiB。
  - 不设置 CORS 头；不写浏览器端登录状态；不支持 `--host 0.0.0.0`。
  - 安全响应头：`x-content-type-options: nosniff`、`referrer-policy: no-referrer`、
    `content-security-policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'`。
- 日志只写方法、路径、状态；不写地址/nodekey/body。

## 8. CLI

```
tailcat-webui [--port <n>] [--binary <path>] [--state-dir <dir>] [--no-open] [--open] [--version] [--help]
```

- 默认 `port=17890`、`binary=tailcat`、`stateDir=defaultStateDir()`；端口占用抛清晰错误（不自动换端口）。
- 启动后打印一行 URL；`--open` 时才尝试打开系统浏览器（失败只提示）。
- `SIGINT`/`SIGTERM` → `app.stop()` 后退出 0。
- 退出码：配置/启动失败 1；正常退出 0。

## 9. 测试与 CI（包内）

- `node --test`：parse/settings/serve-targets/relay/qr/devices/preferences/supervisor（假 runtime）/
  installer（假 fetch、假 runtime，平台矩阵）/manager（假 runtime 端到端）/server（假 manager 或临时 stateDir）。
- 不访问网络、不写真实用户目录（临时目录 + 注入路径）。
- CI：ubuntu/windows/macos × node 20/22；`npm test`、`node --check bin/tailcat-webui.js`、
  `npm pack --dry-run`。截图工作流用 CI 专用 tailcat stub（打印地址/访问日志）起真实 server，
  用 Playwright 截宽屏/窄屏 × 浅/深四张图，上传 artifact。
- 遵守仓库 AGENTS.md：本地不跑测试/构建/截图，全部在 GitHub Actions 验证。

## 10. 独立包的边界（不要做）

- 不 import 任何调用方的专有包；不出现调用方的专有名词。
- 不内置自己的鉴权账号体系；默认只监听回环，远程访问请用 tailcat forward 把端口带过去。
- 不接管防火墙、不改系统代理、不写系统目录；安装只写 `stateDir/bin`。
- 不实现 tailcat 已有的服务类型（ssh/files/exec/exit-node/perf/all），只做普通端口映射与授权。
- 不伪造 tailcat 的行为：所有能力都通过 `tailcat` CLI 调用。
