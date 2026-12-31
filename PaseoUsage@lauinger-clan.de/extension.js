"use strict";

import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import Gio from "gi://Gio";

import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { Extension, gettext as _ } from "resource:///org/gnome/shell/extensions/extension.js";

import { formatClientError, newestSuccess } from "./lib/format.js";
import { PaseoUsageIndicator } from "./lib/indicator.js";
import { fetchUsage, isCancelledError, PaseoErrorCode, startDaemon } from "./lib/paseoClient.js";

// A right click only refreshes when the last successful refresh is older than this.
const STALE_AFTER_MS = 60 * 1000;

// Index of the panel button in each panel box: after the Activities button in the
// left box, before the clock in the center box, before the system menu in the right
// box (an index of -1 appends to the box).
const PANEL_BOX_INDEX = { left: -1, center: 0, right: 0 };

// `panel-position` is the physical side. GNOME Shell shows the left box on the right
// in right-to-left sessions, so the side boxes swap there.
const RTL_BOXES = { left: "right", center: "center", right: "left" };

export default class PaseoUsage extends Extension {
    _logOutput(text) {
        if (this._useLogging) {
            this.getLogger().log(text);
        }
    }

    _isCancelled(cancellable) {
        return cancellable !== this._cancellable || cancellable.is_cancelled();
    }

    _setState(changes) {
        Object.assign(this._state, changes);
        // Rendering works on data from an external tool. A rendering problem must never
        // stop the refresh cycle, otherwise even valid output could not recover the UI.
        try {
            this._indicator.update(this._state);
        } catch (error) {
            this.getLogger().error(`Rendering usage failed: ${error}`);
        }
    }

    refresh({ force = false, autostart = false } = {}) {
        const executable = this._settings.get_string("paseo-executable");
        if (this._activeRequest) {
            // The running request cannot satisfy this one: run again once it finished.
            if (autostart || (force && !this._activeRequest.force) || executable !== this._activeRequest.executable) {
                this._queuedRefresh ??= { force: false, autostart: false };
                this._queuedRefresh.force ||= force;
                this._queuedRefresh.autostart ||= autostart;
            }
            return;
        }

        const cancellable = this._cancellable;
        // Read the command even when the daemon is running so GSettings reports
        // later edits. A queued check will use the new command if it changes.
        const startCommand = autostart ? this._settings.get_string("daemon-start-command") : null;
        const request = { force, executable, startCommand, startCancellable: null };
        this._activeRequest = request;
        this._doRefresh(request, cancellable)
            .catch((error) => this.getLogger().error(`Refreshing usage failed: ${error}`))
            .finally(() => {
                if (this._isCancelled(cancellable)) {
                    return;
                }
                this._activeRequest = null;
                const queued = this._queuedRefresh;
                this._queuedRefresh = null;
                if (queued) {
                    this.refresh(queued);
                } else if (this._state.refreshing) {
                    this._setState({ refreshing: false });
                }
            });
    }

    refreshIfStale() {
        if (Date.now() - this._state.lastSuccess > STALE_AFTER_MS) {
            this.refresh({ force: true });
        }
    }

    _isOutdated(request, cancellable) {
        return (
            this._isCancelled(cancellable) ||
            request.startCancellable?.is_cancelled() ||
            request.executable !== this._settings.get_string("paseo-executable") ||
            (request.startCommand !== null && this._queuedRefresh?.autostart === true)
        );
    }

    async _startDaemon(request, cancellable) {
        this._logOutput("Starting the Paseo daemon");
        // Settings edits can interrupt the launcher without cancelling usage
        // checks or the refresh queued for the new settings.
        const startup = new Gio.Cancellable();
        request.startCancellable = startup;
        const cancelId = cancellable.connect(() => startup.cancel());
        try {
            await startDaemon(request.startCommand, startup, {
                subprocesses: this._subprocesses,
            });
        } catch (error) {
            if (isCancelledError(error) || this._isOutdated(request, cancellable)) {
                return;
            }
            if (error?.code !== PaseoErrorCode.TIMEOUT) {
                this._setState({
                    error: {
                        message: _("Could not start the Paseo daemon."),
                        hint: _("Check the start command and make sure systemd-run --user is available."),
                    },
                    refreshing: false,
                });
                return;
            }
            this._logOutput("Daemon startup timed out, checking usage again");
        } finally {
            cancellable.disconnect(cancelId);
        }
        if (!this._isOutdated(request, cancellable)) {
            // The daemon may be ready even if the launcher timed out. Preserve any forced refresh.
            this._queuedRefresh ??= { force: false, autostart: false };
        }
    }

    async _doRefresh(request, cancellable) {
        const { force, executable } = request;
        this._setState({ refreshing: true });
        this._logOutput(`Running ${executable} usage --json${force ? " --refresh" : ""}`);

        let entries;
        try {
            entries = await fetchUsage(executable, cancellable, {
                refresh: force,
                subprocesses: this._subprocesses,
            });
        } catch (error) {
            // A queued refresh handles changes to the executable or start command.
            if (isCancelledError(error) || this._isOutdated(request, cancellable)) {
                return;
            }
            if (
                request.startCommand !== null &&
                error?.code === PaseoErrorCode.DAEMON_NOT_RUNNING &&
                this._settings.get_boolean("autostart-daemon")
            ) {
                await this._startDaemon(request, cancellable);
                return;
            }
            const message = formatClientError(error, executable);
            // Avoid flooding the journal when the same problem repeats on every timer tick.
            if (message !== this._state.error?.message) {
                this.getLogger().warn(`paseo usage failed: ${message}`);
            }
            const hint = error?.code === PaseoErrorCode.NOT_FOUND ? _("Check the paseo executable in the preferences.") : null;
            this._setState({ error: { message, hint }, refreshing: false });
            return;
        }

        if (this._isOutdated(request, cancellable)) {
            return;
        }
        this._logOutput(`Received ${entries.length} usage report(s)`);
        this._setState({
            entries,
            error: null,
            refreshing: false,
            // Only real provider successes count; an empty list is a successful call with nothing to show.
            lastSuccess: entries.length === 0 ? Date.now() : newestSuccess(entries),
        });
    }

    _panelBox() {
        // Until a position is chosen, keep GNOME Shell's default box for indicators (next
        // to the system menu, on the left in right-to-left sessions), like before the
        // setting existed.
        if (this._settings.get_user_value("panel-position") === null) {
            return "right";
        }
        const side = this._settings.get_string("panel-position");
        const box = Main.panel.get_text_direction() === Clutter.TextDirection.RTL ? RTL_BOXES[side] : side;
        return box in PANEL_BOX_INDEX ? box : "right";
    }

    _addIndicator() {
        const box = this._panelBox();
        this._indicator = new PaseoUsageIndicator(this, this._settings);
        Main.panel.addToStatusArea(this.uuid, this._indicator, PANEL_BOX_INDEX[box], box);
        if (box === "center") {
            this._indicator.fitCenterBox();
        }
    }

    // Destroying the indicator also removes it from Main.panel.statusArea, so it can
    // be added again right away in the new panel box.
    _moveIndicator() {
        this._indicator.destroy();
        this._addIndicator();
        this._setState({});
    }

    _startRefreshTimer() {
        this._stopRefreshTimer();
        const minutes = this._settings.get_int("refresh-interval");
        if (minutes <= 0) {
            this._logOutput("Automatic refresh is off");
            return;
        }
        this._refreshTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, minutes * 60, () => {
            this.refresh({ force: true });
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopRefreshTimer() {
        if (this._refreshTimerId) {
            GLib.Source.remove(this._refreshTimerId);
            this._refreshTimerId = 0;
        }
    }

    enable() {
        this._settings = this.getSettings();
        this._useLogging = this._settings.get_boolean("use-logging");
        this._cancellable = new Gio.Cancellable();
        this._subprocesses = new Set();
        this._activeRequest = null;
        this._queuedRefresh = null;
        this._refreshTimerId = 0;
        this._state = { entries: null, error: null, refreshing: false, lastSuccess: 0 };

        this._addIndicator();

        const refreshForPaseoSetting = (settings, key) => {
            const startup = this._activeRequest?.startCancellable;
            startup?.cancel();
            const autostart = settings.get_boolean("autostart-daemon");
            if (startup && !autostart) {
                // The launcher may already have started the daemon. Recheck once
                // after cancellation, preserving any pending forced refresh.
                this._queuedRefresh = { force: this._queuedRefresh?.force ?? false, autostart: false };
            } else if (autostart || key === "paseo-executable") {
                this.refresh({ autostart });
            }
        };
        const settingsToMonitor = [
            { key: "paseo-executable", callback: refreshForPaseoSetting },
            { key: "autostart-daemon", callback: refreshForPaseoSetting },
            { key: "daemon-start-command", callback: refreshForPaseoSetting },
            { key: "refresh-interval", callback: () => this._startRefreshTimer() },
            { key: "panel-display", callback: () => this._indicator.updatePanel() },
            { key: "panel-position", callback: () => this._moveIndicator() },
            {
                key: "use-logging",
                callback: () => {
                    this._useLogging = this._settings.get_boolean("use-logging");
                },
            },
        ];
        this._settingSignals = settingsToMonitor.map(({ key, callback }) =>
            this._settings.connect(`changed::${key}`, callback)
        );

        // Start with the daemon cache so logging in does not hit every provider at once.
        this.refresh({ autostart: this._settings.get_boolean("autostart-daemon") });
        this._startRefreshTimer();
    }

    disable() {
        this._cancellable.cancel();
        for (const proc of this._subprocesses) {
            proc.force_exit();
        }
        this._subprocesses.clear();
        this._stopRefreshTimer();
        for (const id of this._settingSignals) {
            this._settings.disconnect(id);
        }
        this._indicator.destroy();

        this._indicator = null;
        this._settingSignals = null;
        this._settings = null;
        this._cancellable = null;
        this._subprocesses = null;
        this._activeRequest = null;
        this._queuedRefresh = null;
        this._state = null;
    }
}
