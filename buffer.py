#!/usr/bin/env python3
# -*- coding: utf-8 -*-

# Copyright (C) 2018 Andy Stewart
#
# Author:     Andy Stewart <lazycat.manatee@gmail.com>
# Maintainer: Andy Stewart <lazycat.manatee@gmail.com>
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <http://www.gnu.org/licenses/>.


import os
import platform
import tempfile

from core.utils import PostGui, eval_in_emacs, get_app_dark_mode, interactive, message_to_emacs
from core.webengine import BrowserBuffer
from PyQt6.QtCore import QFileSystemWatcher, QProcess, QUrl


class AppBuffer(BrowserBuffer):

    def __init__(self, buffer_id, url, arguments):
        BrowserBuffer.__init__(self, buffer_id, url, arguments, False)

        self.url = url
        self.preview_dir = tempfile.TemporaryDirectory(prefix="eaf-markdown-")
        self.preview_file = os.path.join(self.preview_dir.name, "preview.html")
        self.rendering = False
        self.refresh_pending = False
        self.dark_mode = get_app_dark_mode("eaf-markdown-dark-mode")

        self.buffer_widget.init_dark_mode_js(__file__)

        self.draw_progressbar = True

        # Check puml code and Java is installed.
        with open(url, "r", encoding="utf-8", errors="ignore") as f:
            import shutil
            if "```puml" in f.read() and shutil.which("java") is None:
                message_to_emacs("Have PlantUML code in file '{}', you need to install Java to preview normally.".format(os.path.basename(url)))

        self.file_watcher = QFileSystemWatcher(self)
        self.file_watcher.fileChanged.connect(self.on_file_changed)
        self.file_watcher.addPath(url)

        # Keep Mume warm. Only the theme travels over the pipe after startup.
        self.renderer = QProcess(self)
        self.renderer.setProcessChannelMode(QProcess.ProcessChannelMode.ForwardedErrorChannel)
        self.renderer.readyReadStandardOutput.connect(self.on_rendered)
        self.renderer.errorOccurred.connect(self.on_render_error)
        self.renderer.finished.connect(self.on_render_finished)
        self.renderer.started.connect(self.render)
        self.renderer.start("node", [
            os.path.join(os.path.dirname(__file__), "render.js"),
            os.path.abspath(url), self.preview_file,
        ])

    @PostGui()
    def on_file_changed(self, path):
        # Editors that save by replacing the file remove the original watch.
        if path not in self.file_watcher.files() and os.path.isfile(path):
            self.file_watcher.addPath(path)
        self.render()

    def render(self):
        if self.renderer.state() != QProcess.ProcessState.Running:
            return
        if self.rendering:
            self.refresh_pending = True
            return
        self.rendering = True
        self.renderer.write(b"dark\n" if self.dark_mode else b"light\n")

    def on_rendered(self):
        while self.renderer.canReadLine():
            result = bytes(self.renderer.readLine()).decode("utf-8", errors="replace").strip()
            if result != "ok" and not result.startswith("error: "):
                continue
            self.rendering = False
            if self.refresh_pending:
                self.refresh_pending = False
                self.render()
            elif result == "ok":
                self.buffer_widget.load(QUrl.fromLocalFile(self.preview_file))
                if platform.system() == "Windows":
                    eval_in_emacs("eaf-activate-emacs-window", [])
            else:
                message_to_emacs("preview failed: " + result[7:])

    def on_render_error(self, error):
        message_to_emacs("Markdown renderer failed: " + self.renderer.errorString())

    def on_render_finished(self, exit_code, exit_status):
        if exit_status == QProcess.ExitStatus.NormalExit and exit_code:
            message_to_emacs("Markdown renderer stopped (exit {}). Check the EAF log.".format(exit_code))

    def destroy_buffer(self):
        self.file_watcher.blockSignals(True)
        self.renderer.blockSignals(True)
        if self.renderer.state() != QProcess.ProcessState.NotRunning:
            self.renderer.kill()
            self.renderer.waitForFinished(1000)
        super().destroy_buffer()
        self.preview_dir.cleanup()

    @interactive
    def update_theme(self):
        self.dark_mode = get_app_dark_mode("eaf-markdown-dark-mode")
        self.render()
