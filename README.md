<p align="center">
  <img src="docs/assets/character.jpg" width="560" alt="猫耳少女抱着像素猫玩偶，身后的屏幕上显示 tailscale up">
</p>

<p align="center"><sub>形象图与图标由 gpt-image-2.6 创作。</sub></p>

[English](README.en.md) · 简体中文

# tailcat-webui

给 [tailcat](https://github.com/tailscale/tailcat) 的一间安静控制台：在浏览器里管理隧道、
端口映射与客户端票根。控制台只监听本机回环地址，远程访问交给 tailcat 的加密隧道。

## 功能

- **一条命令起控制台**：`npx tailcat-webui`，打开 `http://127.0.0.1:17890/` 即可用。
- **票根**：地址、二维码和客户端要执行的 `tailcat forward` 命令放在同一张票上，复制或扫码带走。
- **隧道**：启动、停止、重启、更换地址，按区域或中继主机固定出口。
- **身份与访问**：保存密钥或临时地址、PSK、混合后量子握手、设备白名单、访问日志。
- **中继**：默认中继表，或自定义 DERP map URL（独立保存，可同步给客户端）。
- **安装 tailcat**：检测本机版本，必要时把校验过的发布包装进状态目录；macOS 也可以用 Homebrew。
- **安静且本地**：只绑定 `127.0.0.1`/`::1`，只监听、不对外开端口，不接管系统防火墙或代理。

## 环境要求

- Node.js >= 20.19（ESM，无构建步骤，无运行时依赖）
- tailcat >= 0.8.0：在 `PATH` 里、配置的路径上，或由控制台安装

## 快速开始

```sh
npx tailcat-webui
# 或在仓库里：
node bin/tailcat-webui.js
```

1. 打开控制台打印的本机地址（默认 <http://127.0.0.1:17890/>）。
2. 在“设置 → 隧道与身份”里添加一条端口映射，例如虚拟端口 `13080` 指向 `localhost:8080`。
3. 启动隧道，把总览里的票根地址、二维码和命令交给客户端。

## 票根

独立控制台的票根配对**第一条已保存的端口映射**，命令把那个虚拟端口转到客户端的 `18080`：

```
tailcat forward tc… 18080:13080
```

还没有保存映射时，没有可转发的东西，票根只显示地址与二维码，不显示命令。地址不会写进日志。

客户端执行转发后打开 `http://127.0.0.1:18080/`。两端必须使用同一张中继表：如果保存了自定义
DERP map URL，把它作为 `TAILCAT_DERPMAP_URL=<url>` 同步给客户端；地址自带中继节点时除外。

## 参数

```
tailcat-webui [--port <n>] [--binary <path>] [--state-dir <dir>] [--no-open] [--open] [--version] [--help]
```

| 参数 | 含义 |
| --- | --- |
| `--port <n>` | 控制台本地端口（默认 `17890`）。端口被占用直接报错，不自动换端口。 |
| `--binary <path>` | tailcat 可执行文件的名字或路径（默认 `tailcat`）。 |
| `--state-dir <dir>` | 偏好、设备白名单和受管 tailcat 的存放目录。 |
| `--open` / `--no-open` | 启动后是否尝试打开系统浏览器（默认不打开）。 |
| `--version` / `--help` | 打印版本或帮助。 |

`SIGINT` / `SIGTERM` 会先停止隧道再以 0 退出；配置或启动失败以 1 退出。

## 截图

截图由仓库的 Screenshots 工作流在真实服务上生成，保存在 `docs/screenshots/`：

![总览（浅色）](docs/screenshots/01-overview-light.png)

![猫猫看家装饰卡](docs/screenshots/09-keeper.png)

| 票根 | 二维码 |
| --- | --- |
| ![票根](docs/screenshots/03-ticket-light.png) | ![二维码](docs/screenshots/04-ticket-qr-light.png) |

| 设置 | 诊断 |
| --- | --- |
| ![设置](docs/screenshots/05-settings-light.png) | ![诊断](docs/screenshots/06-diagnostics-light.png) |

| 深色总览 | 手机（390×844） |
| --- | --- |
| ![深色总览](docs/screenshots/02-overview-dark.png) | ![手机总览](docs/screenshots/07-mobile-overview.png) |

未安装 tailcat 时的状态：

![未安装 tailcat](docs/screenshots/08-install-missing.png)

## 文档

- 核心 API 契约与安全模型：[docs/CORE-API.md](docs/CORE-API.md)
- 视觉与交互规范：[docs/DESIGN.md](docs/DESIGN.md)
- 形象图、图标与二维码编码器的版权说明：[NOTICE](NOTICE)

## 许可证

MIT。
