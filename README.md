# gnome-shell-extension-PaseoUsage

<div align="center">

![Gnome Extensions Downloads](https://img.shields.io/gnome-extensions/dt/PaseoUsage@lauinger-clan.de) ![GNOME Shell](https://img.shields.io/badge/GNOME-49%20--%2051-blue?logo=gnome&logoColor=white) ![GitHub License](https://img.shields.io/github/license/ChrisLauinger77/gnome-shell-extension-PaseoUsage)

</div>

Gnome Shell Extension to visualize the plan usage of your coding agents as reported by the [Paseo](https://github.com/getpaseo/paseo) command line tool (`paseo usage --json`).

- Shows the summary limits (for example the 5 hour session and the weekly limit) of every provider directly in the panel.
- Choose the panel display: icon only, icon and percentages, or icon with small bars and percentages.
- Choose the panel position: left, center or right part of the top panel.
- The popup shows one card per provider (Claude, Codex, …) with plan, usage bars, reset times, credits and account.
- Shows when the usage was last refreshed successfully.
- Refreshes automatically in a configurable interval (0 – 60 minutes, 0 turns it off).
- Optionally starts the Paseo daemon when the extension is enabled.
- Mouse buttons on the panel button:
    - Left click: show the usage.
    - Right click: refresh the usage (when the last refresh is older than one minute) and show it.
    - Middle click: open the preferences.
- `paseo` is always called asynchronously, GNOME Shell never blocks while waiting for it.

<p align="left">
  <a href="https://extensions.gnome.org/extension/11891/paseo-usage/">
    <img alt="Get it on GNOME Extensions" width="228" src="https://raw.githubusercontent.com/andyholmes/gnome-shell-extensions-badge/master/get-it-on-ego.svg?sanitize=true"/>
  </a>
</p>

## Screenshots

#### Icon and Settings

![screenshot: icon](docs/icon.png)

![screenshot: settings](docs/screenshot.png)

# Requirements

Install [Paseo](https://github.com/getpaseo/paseo) and start its daemon or enable automatic startup below. You can test the command line tool manually:

```bash
paseo usage --json
```

The extension uses `/usr/local/bin/paseo` by default. A different location can be configured in the preferences.

### Start the Paseo daemon at login

Middle-click the panel indicator to open preferences. Check **Daemon start command**
and apply any edits before turning on **Start the Paseo daemon automatically**.
The option is off by default. The default command is

```text
/usr/local/bin/paseo daemon start --home "~/.paseo/"
```

**The command must start the daemon in the background and exit.** A foreground
daemon will be terminated when the command times out or is cancelled.
The extension expands `~/` to your home directory even inside quotes. Quote paths
containing spaces. If Paseo is installed elsewhere, update both **Paseo executable**
and **Daemon start command**.

Automatic startup requires a running systemd user manager and `systemd-run`
version 254 or newer. The extension runs the command without a shell in a
separate user scope so the daemon and its agents run outside GNOME Shell's
service. If the scope cannot be created, the extension skips startup and
shows an error.

Paseo Usage checks usage when you turn on automatic startup and each time GNOME
enables the extension. With automatic startup on, applying a change to **Paseo
executable** or **Daemon start command** also triggers this check. If Paseo
reports `DAEMON_NOT_RUNNING`, the extension runs the command once and waits up to
10 minutes for it to finish. Changing either setting or turning off automatic
startup cancels a pending start command immediately. If you turn off automatic
startup during a launch, the extension checks usage once more without trying
to start the daemon again. It also checks usage after the command succeeds
or times out, even with automatic refreshes off.

**Unlocking the screen can restart a daemon you stopped manually.** GNOME
disables the extension on lock, which cancels any start command still in
progress. On unlock, GNOME enables the extension again and the startup check
runs again. Regular refreshes leave a stopped daemon alone. To keep it stopped
across unlocks, turn off automatic startup. Turning it off leaves an already
running daemon alone.

#### Alternative using a desktop entry

Use just one startup method to avoid two commands racing at login. If you prefer
to start Paseo independently of the extension, leave the option off, create
`~/.config/autostart/` if it does not exist and save the following as
`~/.config/autostart/paseo-daemon.desktop`:

```ini
[Desktop Entry]
Type=Application
Name=Paseo Daemon
Exec=/usr/local/bin/paseo daemon start --home "/home/your-user/.paseo/"
TryExec=/usr/local/bin/paseo
Terminal=false
```

Replace `/home/your-user/.paseo/` with the absolute path to your Paseo home, or
omit `--home` and its argument to use the default. If Paseo is installed
elsewhere, update the executable path in both `Exec` and `TryExec`.

If the extension checks for usage before the daemon is ready, right-click the
panel indicator to open the popup and retry.

### Download latest release

1. Download the zip file from the [release page](https://github.com/ChrisLauinger77/gnome-shell-extension-PaseoUsage/releases)
2. Install it with `gnome-extensions install --force PaseoUsage@lauinger-clan.de.shell-extension.zip`
3. Enable it with `gnome-extensions enable PaseoUsage@lauinger-clan.de`

### Install from source

Use the `main` branch.

```bash
git clone https://github.com/ChrisLauinger77/gnome-shell-extension-PaseoUsage.git
cd gnome-shell-extension-PaseoUsage
./paseousage.sh install
```

Now restart gnome-shell (log out and in again on Wayland).

# Contributing

Pull requests are welcome.

To update the translation files run
`./paseousage.sh translate` in the extensions directory after your code changes are finished. This will update the files in po folder.
Then [Poedit](https://poedit.net/download) can be used to translate the strings. poedit can also be used to create new localization files.

# Debugging

Logging can be enabled in settings.
Afterwards open a console and type:

journalctl -f -o cat /usr/bin/gnome-shell

You will see now the output in the console when the usage is refreshed.

# ✨️ Contributors

[![Contributors](https://contrib.rocks/image?repo=ChrisLauinger77/gnome-shell-extension-PaseoUsage)](https://github.com/ChrisLauinger77/gnome-shell-extension-PaseoUsage/graphs/contributors)

## Credits

- [Paseo](https://github.com/getpaseo/paseo) for the `paseo usage` command
