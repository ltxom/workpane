# Hosting Workpane

[简体中文](zh-CN/HOSTING.md)

The default installation is a single-owner Workpane on `http://127.0.0.1:18930`. Set `WORKPANE_LOCAL_ORIGIN` if you need a different local port. The built-in preview uses a separate renderer with no network access. The Docker Compose quickstart targets Linux, where host networking lets the app and its local MCP client use the host loopback interface.

<a id="compose-buildx"></a>

## Compose build requirements

If `docker compose up --build -d` reports that it needs buildx 0.17 or later, upgrade buildx. If standalone `docker build` works on the host, build from the source directory and start Compose using the local image:

```sh
docker build -t workpane-local:dev .
docker compose up -d --no-build
```

If you set `WORKPANE_IMAGE_TAG`, tag the image with the same value.

<a id="compose-mcp"></a>

## Connect MCP with Compose

If deployment selected a project with `-p mywp`, `COMPOSE_PROJECT_NAME` or `name:` in a Compose file, select that same project in the MCP command. For example, add `--project-name mywp` after `compose` and keep the file options used during deployment. Alternatively, run `docker compose ps -q app` in the deployment directory with the original options before `ps`, then target the running app container by ID or name:

```sh
docker exec -i mywp-app-1 node --disable-warning=ExperimentalWarning scripts/local-install.mjs mcp
```

Use `docker` as the MCP client command and pass each remaining word as an argument. Keep `-i` for stdin and leave TTY allocation off. A container ID changes when Compose recreates it. Update the client configuration or use a stable container name.

## Choose a web address

Set the following variables in the Compose project's `.env` file or in the service manager's environment. The sample configuration also works with direct Node.js installations using the environment loader below. Use an independent, randomly generated password and protect the file or environment that stores it.

| Setting                 | Example                                        | Purpose                                                                                                          |
| ----------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `WORKPANE_WEB_ORIGIN`   | `https://workpane.example.org`                 | Public browser origin and base for notification links. Omit it for localhost-only use.                           |
| `WORKPANE_WEB_HOST`     | `127.0.0.1`                                    | IP address the authenticated web listener binds to. Use `0.0.0.0` to bind all IPv4 interfaces, or `::` for IPv6. |
| `WORKPANE_WEB_PORT`     | `18931`                                        | Port of the authenticated HTTP upstream.                                                                         |
| `WORKPANE_WEB_USER`     | `workpane`                                     | Browser login name.                                                                                              |
| `WORKPANE_WEB_PASSWORD` | A generated password of at least 24 characters | Browser login password.                                                                                          |

For access from a browser on another machine, terminate HTTPS at the reverse proxy or ingress of your choice. Forward to the authenticated web port and preserve the original `Host` header, including any nonstandard port. The upstream listener speaks HTTP. Keep it private to the proxy or trusted network. Use an origin with HTTPS for PWA installation and Web Push on a remote device. The local operator port is for the machine running Workpane and its MCP process. Keep it out of proxy and port-forwarding rules.

If your tunnel cannot preserve `Host`, use a trusted loopback proxy to set the fixed public host (for example, `proxy_set_header Host workpane.example.org;` in Nginx) before forwarding to the authenticated web port. Keep `WORKPANE_WEB_ORIGIN` set to the actual HTTPS URL used by the browser. The HTTP 403 response reports the expected host, including any nonstandard port.

The web login and local operator both open the same owner's data. Native MCP operator requests and scoped integration tokens are accepted on the loopback listener. If different people need private data, run separate instances with separate storage and credentials.

## Optional features

- Push is off in the sample deployment. Set `WORKPANE_PUSH_DISABLED=false`, configure the external HTTPS origin and `WORKPANE_PUSH_SUBJECT`, then subscribe from a supported installed browser.
- File browser and asset import roots are explicit allowlists. Mount only the directories you intend to expose. Browser file access through the network listener requires `WORKPANE_FILE_WEB_ENABLED=true`. Keep the file browser and import roots empty to leave them off. The mounted file browser and MCP local asset import require Linux file-descriptor path checks. Leave their roots unset on macOS and upload attachments in the browser.
- Dictation uses an optional operator-supplied executable and arguments in `WORKPANE_DICTATION_COMMAND_JSON`. That executable must be installed in the app's environment.
- Back up the Workpane data volume and store its backup privately. It contains workspace data and the generated local operator credential.

See [the example configuration](../config/workpane.env.example) for setting names.

## Run the app directly

For development, install dependencies and build the frontend, then run:

```sh
node --disable-warning=ExperimentalWarning --env-file-if-exists=workpane.env scripts/local-install.mjs server
```

Use the same environment file for `node --disable-warning=ExperimentalWarning --env-file-if-exists=workpane.env scripts/local-install.mjs mcp`. Rendering requires a preview worker at the configured Unix socket. The Compose setup supplies that isolation by default. Run a separate data directory and ports if a development server shares a machine with another Workpane instance.

<a id="native-node"></a>

### Native MCP client

Use the absolute paths for Node and the extracted source. With the default app configuration, the client can use the same default XDG environment file. If you changed `WORKPANE_ENV_FILE`, specify its actual absolute path below. Keep the data directory and local origin the same as the app's if you set either in the app's shell environment.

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

With default settings, use the absolute path of `~/.config/workpane/workpane.env`. For an Apple Silicon Homebrew installation, `/opt/homebrew/bin/node` is a common Node path. After discovery, call `get_guide({})` and `list_workspaces({})` to verify the client can reach Workpane over loopback. A sandbox can allow tool discovery while blocking localhost requests. Run the launcher in a regular Terminal if your shell has restricted network or listener access, and run the MCP client where it can reach the same loopback listener.

## Local trust and optional Compose features

Local HTTP browser reads trust processes on the host. The MCP operator token gives the same broad authority, including personal Experience state and screenshots. Run on a trusted host and keep the local port out of network proxies. Grant outside integrations a scoped token. See the [capability matrix](WORKSPACE-API.md).

Compose forwards the allowed root, scoped grants and dictation settings listed in its app environment. Use a Compose override to bind only approved directories read-only inside the app. Use paths as seen from the container. Dictation requires your chosen executable to be present in a derived app image. The isolated preview keeps its separate networkless configuration and receives neither the data volume nor file-root mounts.

The direct Node command is a development option. For isolated preview use Compose, or deploy the same worker with an equivalent independent sandbox, no network, and a shared Unix socket. `WORKPANE_ENV_FILE` selects the configuration used by `npm start`; with no override it reads the XDG Workpane configuration directory. Standard Linux Compose is the tested production path. Other hosts and container engines require separate verification. See [Backup and restore](BACKUP.md).

## Installed app startup

By default, opening Workpane from the home screen resumes the last tab on that device. Choose **Settings → On launch → Home** to start at Home instead. Explicit links open their targets. Reloading keeps the current session.

The browser stores navigation references, pane layout, back history and reading offsets locally. They do not sync between devices. Clearing site data removes them. Save edits before leaving. Unsaved input and transient controls are outside the snapshot.
