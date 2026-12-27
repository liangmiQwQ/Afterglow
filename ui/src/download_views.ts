// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import { html, nothing } from 'chrome://resources/lit/v3_0/lit.rollup.js'

import type { Download } from './browser.mojom-webui.js'
import { browserProxyFactory, DownloadOperation, DownloadState } from './browser.mojom-webui.js'
import { button, icon } from './controls.js'
import type { downloadPreviews } from './download_progress.js'
import { fileSize, overallProgress, progressLabel, transferSummary } from './download_progress.js'
import type { Session } from './session.js'

export function running(item: Download) {
  return item.state === DownloadState.kRunning || item.state === DownloadState.kPaused
}

export function fileStatus(item: Download) {
  const source = item.host ? `Download from ${item.host}` : 'Local download'
  switch (item.state) {
    case DownloadState.kRunning:
    case DownloadState.kPaused: {
      return progressLabel(item, item.state === DownloadState.kPaused)
    }
    case DownloadState.kCancelled: {
      return 'Cancelled'
    }
    case DownloadState.kInterrupted: {
      return item.canResume ? 'Interrupted · Resume available' : 'Interrupted'
    }
    case DownloadState.kRemoved: {
      return 'File removed'
    }
    case DownloadState.kBlocked: {
      return 'Review in Downloads'
    }
    default: {
      return source
    }
  }
}

export function downloadViews(
  session: Session,
  previews: ReturnType<typeof downloadPreviews>,
  menu: (event: MouseEvent, item: Download) => void,
  manage: () => void
) {
  const { handler } = browserProxyFactory.getInstance()
  function recentDownloads(files: Download[]) {
    const recent = files
      .values()
      .filter(file => file.canOpen || file.canReveal)
      .take(4)
      .toArray()
    return html`<strong>Recent Downloads</strong>
      ${
        recent.length > 0
          ? recent.map(
              file => html`<button title="${file.name}"
          @contextmenu="${(e: MouseEvent) => menu(e, file)}"
          @click="${() => (file.canReveal ? handler.revealDownload(file.guid) : handler.openDownload(file.guid))}">
          ${icon(file.canReveal ? 'folder' : 'download', 15)}<span>${file.name}</span>
        </button>`
            )
          : html`<small>No recent downloads</small>`
      }`
  }

  function sidebarTransfers(transfers: ReadonlyMap<string, Download>) {
    if (transfers.size === 0) {
      return nothing
    }
    return html`<div class="sidebar-transfers">
      ${[...transfers.values()].map(
        file => html`<div title="${file.name} · ${fileStatus(file)}">
        <span>${file.name}<small>${transferSummary(file, file.state === DownloadState.kPaused)}</small></span>
        ${button('close', 'Cancel Download', () => handler.downloadCommand(file.guid, DownloadOperation.kCancel), false, 14)}
      </div>`
      )}
    </div>`
  }

  function indicator(transfers: ReadonlyMap<string, Download>, badge?: Download) {
    if (transfers.size > 0) {
      const progress = overallProgress(transfers.values())
      const paused = transfers.values().every(item => item.state === DownloadState.kPaused)
      return html`<span class="download-ring" data-unknown="${progress < 0}" data-paused="${paused}"
          style="--progress:${progress < 0 ? 28 : progress}%" aria-hidden="true">
        ${paused ? 'Ⅱ' : icon('down', 12)}
      </span>`
    }
    if (!badge) {
      return nothing
    }
    return badge.state === DownloadState.kComplete
      ? preview(badge, true, true)
      : badge.state === DownloadState.kCancelled
        ? nothing
        : html`<span class="download-error" aria-hidden="true">!</span>`
  }

  function preview(item: Download, visible: boolean, badge = false) {
    const image = item.canReveal && !session.incognito && previews.get(item.guid, visible)
    return html`<span class="${badge ? 'file-badge' : 'file-art'}" aria-hidden="true">
      ${image ? html`<img src="${image}" draggable="false" alt="">` : nothing}
    </span>`
  }

  function fileCard(item: Download, index: number, firstFile: number) {
    const showMenu = (e: MouseEvent) => menu(e, item)
    const status = fileStatus(item)
    const name = item.name || item.host || 'Download'
    const paused = item.state === DownloadState.kPaused
    const active = running(item)
    const blocked = item.state === DownloadState.kBlocked
    const resume = paused || item.state === DownloadState.kInterrupted
    const title = `${name} · ${status}${item.total > 0n && !active ? ` · ${fileSize(item.total)}` : ''}`
    return html`<div class="file-card" title="${title}" @contextmenu="${showMenu}">
        <button ?disabled="${!item.canOpen && !blocked}" @click="${() =>
          blocked ? manage() : handler.openDownload(item.guid)}"
            draggable="${item.canReveal}"
            @dragstart="${(e: DragEvent) => {
              e.preventDefault()
              if (item.canReveal) {
                handler.downloadCommand(item.guid, DownloadOperation.kDrag)
              }
            }}">
          ${preview(item, index >= firstFile - 1 && index < firstFile + Math.ceil(innerHeight / 56) + 1)}
          <span>${name}<small>${status}</small></span>
        </button>
        ${
          active || (resume && item.canResume)
            ? html`<button class="icon transfer-action" aria-label="${resume ? 'Resume' : 'Pause'}"
                  title="${resume ? 'Resume' : 'Pause'}" ?disabled="${resume && !item.canResume}"
                  @click="${() =>
                    handler.downloadCommand(
                      item.guid,
                      resume ? DownloadOperation.kResume : DownloadOperation.kPause
                    )}">
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <path fill="currentColor" d="${resume ? 'M3 1 13 7 3 13Z' : 'M3 2h3v10H3zM8 2h3v10H8z'}" />
                </svg>
              </button>`
            : item.canReveal
              ? button(
                  'search',
                  'Show in Finder',
                  () => handler.revealDownload(item.guid),
                  false,
                  15
                )
              : nothing
        }
        ${button('dots', 'More Actions', showMenu, false, 15)}
        ${
          active
            ? html`<progress aria-label="${name}" max="100" value="${item.progress >= 0 ? item.progress : nothing}"></progress>`
            : nothing
        }
      </div>`
  }

  return { recentDownloads, sidebarTransfers, indicator, fileCard }
}
