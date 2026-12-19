# 部署 Workpane

[English](../HOSTING.md)

默认安装为单所有者实例，地址为 `http://127.0.0.1:18930`。用 `WORKPANE_LOCAL_ORIGIN` 修改本机端口。Linux Docker Compose 使用主机网络，应用与本机 MCP 可共用回环接口。预览由独立、无网络访问的渲染容器处理。

<a id="compose-buildx"></a>

## Compose 构建要求

如果 `docker compose up --build -d` 报 buildx 版本低于 0.17，请升级 buildx。若主机的 `docker build` 仍可用，可以从源码目录单独构建，再让 Compose 使用本地镜像：

```sh
docker build -t workpane-local:dev .
docker compose up -d --no-build
```

如设置了 `WORKPANE_IMAGE_TAG`，构建命令需使用同一个标签。

<a id="compose-mcp"></a>

## 用 Compose 连接 MCP

启动命令若用了 `-p mywp`、`COMPOSE_PROJECT_NAME` 或配置中的 `name:`，MCP 命令也要选择同一项目。例如在 `compose` 后加 `--project-name mywp`，并保留用于部署的配置文件选项。也可在部署目录用原来的 Compose 选项运行 `docker compose ps -q app`（把这些选项放在 `ps` 前），再将获取的容器 ID 或容器名用于下面的命令：

```sh
docker exec -i mywp-app-1 node --disable-warning=ExperimentalWarning scripts/local-install.mjs mcp
```

将 `docker` 用作 MCP 客户端的命令，其余词作为参数。保留 `-i`，不要分配 TTY。若容器重建，容器 ID 会变化，请更新配置或使用稳定的容器名。

## 自定义网页入口

在 Compose 的 `.env` 或服务管理器环境中配置以下变量。为网页登录单独生成随机密码，并妥善保存配置。

| 配置                    | 示例                           | 用途                                                               |
| ----------------------- | ------------------------------ | ------------------------------------------------------------------ |
| `WORKPANE_WEB_ORIGIN`   | `https://workpane.example.org` | 浏览器访问地址，并用作通知链接的来源。省略即仅启用本机入口。       |
| `WORKPANE_WEB_HOST`     | `127.0.0.1`                    | 网页监听地址。用 `0.0.0.0` 监听全部 IPv4 接口，用 `::` 监听 IPv6。 |
| `WORKPANE_WEB_PORT`     | `18931`                        | 需要鉴权的网页监听端口。                                           |
| `WORKPANE_WEB_USER`     | `workpane`                     | 网页登录用户名。                                                   |
| `WORKPANE_WEB_PASSWORD` | 至少 24 个字符的随机密码       | 网页登录密码。                                                     |

从其他设备访问时，用你选用的反向代理或入口终止 HTTPS。向已鉴权的 HTTP 网页端口转发并保留原始 `Host`（包括非标准端口）。将上游监听端口留在代理所在的可信网络。远程 PWA 和 Web Push 使用 HTTPS。只在主机上使用本机操作员入口，避免对外转发这个端口。

如果隧道会将 `Host` 改成上游地址，且无法配置保留原值，请在可信的本机代理中将其设为固定的公开 Host（例如 Nginx 的 `proxy_set_header Host workpane.example.org;`），再转发给已鉴权的网页端口。`WORKPANE_WEB_ORIGIN` 仍应设置为实际浏览器访问的 HTTPS 地址。HTTP 403 响应会显示服务端期望的 Host，包括非标准端口。

网页登录和本机操作员共享同一所有者的数据。原生 MCP 和受限集成凭证均在回环入口校验。需要分开存储和权限时，可为各所有者运行独立实例。

## 可选能力

- 示例部署默认关闭推送。设 `WORKPANE_PUSH_DISABLED=false`，配置外部 HTTPS 地址和 `WORKPANE_PUSH_SUBJECT`，再从支持推送的已安装浏览器订阅。
- 文件浏览与文件导入使用独立的允许目录。只挂载你希望授权的路径。网络入口还须设置 `WORKPANE_FILE_WEB_ENABLED=true` 才能使用文件浏览。 挂载目录浏览和 MCP 本机附件导入依赖 Linux 的文件描述符路径校验。macOS 上请留空这两项目录配置，并通过浏览器上传附件。
- 听写通过 `WORKPANE_DICTATION_COMMAND_JSON` 配置可执行文件及参数。可执行文件须安装在应用的运行环境中。
- 私下保管数据卷及其备份，其中包含工作数据和首次启动时生成的本机操作员凭证。

完整参数见 [示例配置](../../config/workpane.env.example)。

## 直接运行

安装依赖并构建后，运行 `node --disable-warning=ExperimentalWarning --env-file-if-exists=workpane.env scripts/local-install.mjs server`。启动 MCP 时使用同一个环境文件并将最后的参数换成 `mcp`。视觉预览需要在所配置的 Unix socket 上启动独立渲染器。Compose 已包含这项配置。同机开发时使用独立数据目录与端口。

<a id="native-node"></a>

### 本机 MCP 客户端

配置 Node 和解压目录的绝对路径。应用使用默认配置时，客户端使用同一个 XDG 配置文件。若通过 `WORKPANE_ENV_FILE` 指定了文件，填入实际的绝对路径。在应用启动终端单独配置过数据目录或本机端口时，客户端也要使用相同的值。

```json
{
  "mcpServers": {
    "workpane": {
      "command": "/absolute/path/to/node",
      "args": [
        "--disable-warning=ExperimentalWarning",
        "--env-file-if-exists=/absolute/path/to/workpane.env",
        "/absolute/path/workpane-public/scripts/local-install.mjs",
        "mcp"
      ]
    }
  }
}
```

默认配置文件为 `~/.config/workpane/workpane.env`，请填写展开后的绝对路径。Apple Silicon 上用 Homebrew 安装的 Node 通常在 `/opt/homebrew/bin/node`。工具发现后，调用 `get_guide({})` 和 `list_workspaces({})` 验证客户端能连上本机应用。沙箱可能允许工具发现，却限制访问 localhost。如果当前 Shell 限制联网或本机监听，请从普通 Terminal 启动，并让 MCP 客户端在能访问同一个回环地址的环境中运行。

## 本机信任与 Compose 可选能力

本机网页读取信任主机上的进程。本机 MCP 操作员可读写整个实例的数据，包括个人 Experience State，截图也可能包含其中的值。只在受信任的主机上使用本机入口，禁止把它转发到外网。第三方集成用受限凭证，见 [能力说明](WORKSPACE-API.md)。

Compose 传入应用所需的允许目录、受限授权和听写参数。使用 override 仅将获授权的目录以只读方式挂载到应用容器，配置路径按容器内的实际路径填写。听写需要在衍生镜像中安装所选服务。独立预览容器没有网络，也不挂载业务数据卷或文件根。

直接运行 Node 适合本机开发。生产预览推荐使用 Compose，或为同一 worker 配置等效的独立网络隔离及共享 Unix socket。`npm start` 通过 `WORKPANE_ENV_FILE` 指定配置路径，未设置时读取 XDG 下的 Workpane 配置目录。Linux Compose 是本次验收的平台，其他环境需单独验证。参阅 [备份和恢复](BACKUP.md)。

## 从主屏幕启动

从主屏幕启动 Workpane 时，默认恢复本机上次打开的标签页。选择**设置 → 启动时打开 → 首页**即可改为每次从首页开始。直接打开链接会前往指定页面，刷新保留当前会话。

浏览器在本地保存页面引用、窗格布局、返回历史和阅读位置。它们不会跨设备同步，清除站点数据后会丢失。离开前请先保存编辑，未提交的输入和临时控件状态不在恢复范围内。
