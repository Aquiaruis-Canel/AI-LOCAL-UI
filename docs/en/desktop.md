# Desktop app (`desktop/`)

**English** · [Español](../escritorio.md)

The `desktop/` folder turns the project into a Windows or Linux program that **doesn't need XAMPP**: it carries its own PHP and
opens the interface in an Electron window.

```
desktop/
├── package.json           Electron, electron-builder and the packaging configuration
├── main.js                Main process: starts the PHP servers and the proxy, opens the window, menus, Ollama
├── preload.js             Safe bridge to the page: prompt(), folder picker
├── prompt.html            Small window that replaces prompt() (Electron doesn't implement it)
├── prompt-preload.js      That small window's bridge
├── router.php             php -S router: plays the role of Apache and the .htaccess files
├── php.ini                Windows portable PHP configuration (extensions, limits, no buffering)
├── build/icon.png         App icon (512×512)
├── preparar-php.ps1       Downloads PHP 8.3 for Windows and cacert.pem (into desktop/php)
├── preparar-php.sh        Downloads static PHP 8.3 for Linux and cacert.pem (into desktop/php-linux)
├── construir.bat          Windows: builds the installer and the portable version
├── construir.sh           Linux: builds the AppImage and the .tar.gz
├── construir-linux.bat    Windows: runs construir.sh inside Docker
├── probar.bat · probar.sh Opens the app without packaging (to test changes)
└── importar-mysql.bat     Brings in the data from the XAMPP/MySQL version
```

Script names are in Spanish: *construir* = build, *probar* = test, *preparar* = prepare, *importar* = import.

## How it starts

```mermaid
sequenceDiagram
    participant E as Electron (main.js)
    participant P as 4 × php.exe -S (internal ports)
    participant W as Window
    participant O as Ollama
    E->>E: Single-instance lock
    E->>P: spawn each PHP with php.ini, router.php and IA_LOCAL_DATA
    loop up to 15 s
        E->>P: GET /index.html (on each one)
    end
    E->>E: Node proxy on 127.0.0.1:8765
    E->>W: loadURL(http://127.0.0.1:8765/)
    W->>E: did-finish-load
    E->>O: GET /api/version
    alt Ollama closed but installed
        E->>O: starts «ollama app.exe» (or «ollama serve») and waits up to 30 s
        E->>W: loadModels()
    else Not installed
        E->>W: Notice with a link to ollama.com/download
    end
```

1. **Single copy:** if one is already open, it's brought to the front.
2. **PHP:** **4 copies** of `php.exe` from `resources/php` (or `desktop/php` when not packaged) are started, each on a free
   internal port, with:
   - on Windows, `-c php.ini` and, with absolute paths, `extension_dir`, `curl.cainfo` and `openssl.cafile` (the program folder may
     contain spaces); on Linux, the same settings as `-d` (see [Linux](#linux));
   - `-S 127.0.0.1:<internal port> -t <web> router.php`;
   - the environment variables `IA_LOCAL_DATA` (data folder) and `IA_LOCAL_OLLAMA`.

   Why several? `php -S` handles **one request at a time** and on Windows it doesn't support `PHP_CLI_SERVER_WORKERS`. With a single PHP,
   while a model was downloading (or a long answer was being generated) everything else waited in line, and the download also waited
   for any other request to finish. The number can be changed with the `IA_LOCAL_WORKERS` variable (1–16).
3. **Proxy:** a small Node HTTP server (in `main.js`) listens on the app's port and passes each request to the PHP with the fewest
   requests in progress. It doesn't buffer anything: each chunk of a streaming answer goes out as soon as it arrives. If the page cuts
   the request (Stop, Cancel), the PHP request is cut too. If a PHP crashes, it's restarted automatically.
4. **Port:** 8765, fixed so the API URL doesn't change. If it's taken, a random free one is used.
   It can be changed with the `IA_LOCAL_PORT` environment variable.
5. **Log:** the PHP servers' output goes to `%APPDATA%\Local AI UI\php.log`, which rotates past 5 MB. If a PHP exits more than
   10 times in a minute, a notice appears.
6. **On exit:** every Ollama model is unloaded from memory (4 s at most) and the PHP servers are stopped. Ollama stays open.

## Paths

| What | Not packaged (`probar.bat`) | Installed program |
| --- | --- | --- |
| Web (`index.html`, `api.php`, `server/`…) | project folder | `resources\web` |
| PHP | `desktop\php` | `resources\php` |
| `router.php`, `php.ini` | `desktop\` | `resources\` |
| Data (SQLite, gallery) | `%APPDATA%\Local AI UI\data` | same |
| PHP log | `%APPDATA%\Local AI UI\php.log` | same |

On Linux, PHP is in `resources/php` (or `desktop/php-linux` when not packaged) and the data and log are in `~/.config/Local AI UI/`.

The **Archivo** (File) menu (shown with the Alt key) opens the data folder and the log, and copies the API URL.

## `router.php`

`php -S` doesn't read `.htaccess`, so the router reproduces its rules:

| Request | Response |
| --- | --- |
| Any page requested from a frame (`Sec-Fetch-Dest: iframe`) | 403 (the app is never loaded inside the preview) |
| `/server/…`, `/data/…`, `/desktop/…`, hidden files, paths with `..` | 403 |
| `/galeria/<file>` | The image from `IA_LOCAL_DATA/galeria` |
| `/api.php` and `/api.php/v1/…` | Runs `api.php` with `PATH_INFO` |
| Any other `.php` | 403 |
| Everything else | Static file |

## Window security

- `contextIsolation` on. The page only sees `window.iaDesktop` (`prompt`, `pickFolder`, `openDataFolder`).
- External links open in the system browser (`setWindowOpenHandler`, `will-navigate`). Only `about:blank` windows
  are allowed (PDF export).
- Frames (the code panel preview) can't navigate to any website (`will-frame-navigate`).
- The proxy and the PHP servers only listen on `127.0.0.1`: other computers on the network can't connect.

## Building

Requirements: Windows 10/11 x64 and [Node.js LTS](https://nodejs.org) (only for building).

```bat
desktop\construir.bat
```

1. Checks for Node.js.
2. If `desktop\php\php.exe` doesn't exist, runs `preparar-php.ps1`: looks up the latest 8.3 NTS x64 version in windows.php.net's
   `releases.json` (or in the folder listing if that fails), checks its SHA-256, unzips it and downloads `cacert.pem` from curl.se.
3. Copies the Visual C++ runtime (`vcruntime140.dll`, `vcruntime140_1.dll`, `msvcp140.dll`) next to `php.exe`, so it works
   on computers that don't have it installed.
4. `npm install` and `npm run dist` (`electron-builder --win nsis portable --x64`).

Output in `desktop\dist`:

| File | What it is |
| --- | --- |
| `Local AI UI-<version>-x64-nsis.exe` | Per-user installer (no administrator needed; lets you pick the folder; creates a shortcut) |
| `Local AI UI-<version>-portable.exe` | A single file that opens without installing |
| `win-unpacked\` | The uncompressed app (`Local AI UI.exe` + resources). It can be zipped and distributed that way. |

What goes into the package (`build.extraResources` in `package.json`): the whole project folder into `resources\web`
**except** `desktop/`, `data/`, `galeria/`, `searxng/`, `docs/`, `.git`, `*.sqlite*`, `limpiar.bat`, `.gitignore`, `.gitattributes`, `README.md`,
`README.es.md` and `CITATION.cff`; plus `php/`, `router.php` and `php.ini`.

To change the program's version, edit `"version"` in `desktop/package.json`.

### Build problems

| Symptom | Fix |
| --- | --- |
| Only `win-unpacked` appears, no installer. In the window: «Cannot create symbolic link… A required privilege is not held by the client» | Turn on Windows **Developer Mode** (Settings → System → For developers) or run `construir.bat` as administrator. |
| «Falta Node.js» (Node.js missing) | Install Node.js LTS and open a new console. |
| Error downloading PHP | Download the «VS16 x64 Non Thread Safe» zip from windows.php.net by hand and unzip it into `desktop\php`. |
| The app opens and says PHP keeps closing | Check `%APPDATA%\Local AI UI\php.log`. |
| «Windows protected your PC» when opening the program | The program isn't signed: «More info» → «Run anyway». |

## Linux

**Building.** You need x86_64 Linux (or WSL) with Node.js LTS, or Docker:

```bash
bash desktop/construir.sh     # on Linux or WSL
```

```bat
desktop\construir-linux.bat   :: from Windows, with Docker Desktop running (image electronuserland/builder:20)
```

1. If `desktop/php-linux/php` doesn't exist, `preparar-php.sh` downloads the latest **static** PHP 8.3 from
   [static-php-cli](https://static-php.dev) (the «common» bundle, which already includes curl, pdo_sqlite, mbstring, openssl, dom and
   fileinfo) and `cacert.pem` from curl.se, and checks that no extension is missing. That server doesn't publish SHA-256 sums, so the
   script can't verify them as it does on Windows.
2. `npm install` and `npm run dist:linux` (`electron-builder --linux AppImage tar.gz --x64`).

`construir-linux.bat` keeps the Linux `node_modules` in a separate Docker volume, so it doesn't overwrite the Windows Electron that
`probar.bat` uses. Building from WSL on the Windows folder (`/mnt/e/…`) would overwrite it: run `npm install` again on Windows afterwards.

Output in `desktop/dist`:

| File | What it is |
| --- | --- |
| `local-ai-ui-<version>-x86_64.AppImage` | A single file: `chmod +x` and run |
| `local-ai-ui-<version>-x64.tar.gz` | The app uncompressed (run `local-ai-ui`) |
| `linux-unpacked/` | The same, not compressed |

**How it uses PHP.** It runs the bundled static PHP with `-n` (no foreign php.ini) and the `php.ini` settings passed as `-d`.
If it's missing (for example, with `probar.sh` before running `preparar-php.sh`), it uses the system `php` with its own
configuration. On startup it checks that PHP has the required extensions and, if one is missing, says which package to install
(`sudo apt install php-cli php-curl php-sqlite3 php-mbstring php-xml` on Debian/Ubuntu).

**Ollama.** If it doesn't answer, the app looks for `ollama` in `/usr/local/bin`, `/usr/bin` and `~/.local/bin` and runs `ollama serve`.
If you installed it with the official script, it usually already runs as a systemd service.

**Linux problems:**

| Symptom | Fix |
| --- | --- |
| The AppImage doesn't open: «dlopen(): error loading libfuse.so.2» | Install FUSE 2 (`sudo apt install libfuse2`, on Ubuntu 24.04 `libfuse2t64`) or run it with `--appimage-extract-and-run`. |
| «The SUID sandbox helper binary was found, but is not configured correctly» (Ubuntu 24.04 and others with AppArmor) | Run it with `--no-sandbox`. |
| «A PHP le faltan estas extensiones…» (PHP is missing these extensions) | Install the packages the message lists, or build with `construir.sh` (it bundles its own PHP). |

## Testing without packaging

`desktop\probar.bat` (Windows) or `bash desktop/probar.sh` (Linux) downloads PHP and Electron if needed and runs `npm start`. Web changes show up with **Ctrl+R**;
changes to `main.js` require closing and reopening.

## Importing data from the MySQL version

Start MySQL in XAMPP and run `desktop\importar-mysql.bat` (optional: `importar-mysql.bat host user password database`).
It copies chats, images, memory, search engine settings, API keys and the gallery into `%APPDATA%\Local AI UI\data`. It doesn't delete anything from MySQL.
