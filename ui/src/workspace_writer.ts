// oxlint-disable max-classes-per-file -- Each window owns one stateful persistence controller.
// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import type { WorkspaceDelta } from './browser.mojom-webui.js'
import type { Entry, Workspace } from './workspace.js'
import { hasChanges, WorkspaceChanges } from './workspace_changes.js'

type Outcome = 'ok' | 'retry' | 'conflict' | 'invalid'
type Commit = (revision: number, delta: WorkspaceDelta) => Promise<Outcome>

// Coalesce live edits behind at most one unacknowledged batch.
// Never replace live objects on acknowledgement.
export class WorkspaceWriter {
  private readonly changes: WorkspaceChanges
  private readonly state: Workspace
  private readonly commit: Commit
  private readonly report: (message: string) => void
  private revision: number
  private timer?: ReturnType<typeof globalThis.setTimeout>
  private pending?: WorkspaceDelta
  private running?: Promise<boolean>
  private dirty = false
  private structural = false
  private readonly touched = new Set<Entry>()
  private blocked = false
  private retry = 0
  private since = 0
  private holds = 0
  private moveId = ''

  constructor(
    state: Workspace,
    initial: WorkspaceDelta,
    revision: number,
    commit: Commit,
    report: (message: string) => void
  ) {
    this.state = state
    this.changes = new WorkspaceChanges(initial)
    this.revision = revision
    this.commit = commit
    this.report = report
  }

  changed(tab?: Entry) {
    if (this.blocked) {
      return
    }
    this.dirty = true
    if (!this.structural) {
      if (tab) {
        this.touched.add(tab)
      } else {
        this.structural = true
        this.touched.clear()
      }
    }
    if (!this.since) {
      this.since = performance.now()
    }
    if (!this.retry && !this.holds) {
      this.schedule(Math.min(60, 300 - (performance.now() - this.since)))
    }
  }

  // Group confirmed strip removals, archive order, and successor selection.
  hold() {
    ++this.holds
    globalThis.clearTimeout(this.timer)
  }

  release(moveId = '') {
    if (moveId) {
      this.moveId = moveId
    }
    if (--this.holds === 0) {
      this.changed()
    }
  }

  abortMove() {
    this.block('Tab transfer interrupted. Reopen Afterglow before making more edits.')
  }

  private block(message: string) {
    this.blocked = true
    globalThis.clearTimeout(this.timer)
    this.touched.clear()
    this.pending = undefined
    this.report(message)
  }

  private schedule(delay: number) {
    globalThis.clearTimeout(this.timer)
    this.timer = globalThis.setTimeout(() => void this.flush(), delay)
  }

  async flush(): Promise<boolean> {
    globalThis.clearTimeout(this.timer)
    if (this.blocked || this.holds) {
      return false
    }
    if (this.running) {
      const ok = await this.running
      return ok && this.flush()
    }
    if (!this.pending && this.dirty) {
      const delta = this.changes.capture(this.state, this.structural ? undefined : this.touched)
      this.touched.clear()
      this.structural = false
      this.dirty = false
      this.since = 0
      // Even a pin already at its original URL must acknowledge the move.
      if (this.moveId || hasChanges(delta)) {
        delta.moveId = this.moveId
        this.moveId = ''
        this.pending = delta
      }
    }
    if (!this.pending) {
      return true
    }
    this.running = this.send(this.pending)
    const ok = await this.running
    this.running = undefined
    return ok && (!this.dirty || this.flush())
  }

  private async send(changes: WorkspaceDelta) {
    let status: Outcome
    try {
      status = await this.commit(this.revision, changes)
    } catch {
      // A disconnected pipe has an ambiguous result.
      // Reload the persisted revision before sending further mutations.
      this.block('Workspace disconnected. Changes may be unsaved. Reopen Afterglow.')
      return false
    }
    if (this.blocked) {
      return false
    }
    if (status === 'retry') {
      this.report('Couldn’t save the workspace. Check free disk space. Retrying…')
      this.retry = Math.min(30_000, this.retry * 2 || 1000)
      this.schedule(this.retry)
      return false
    }
    if (status !== 'ok') {
      this.block(
        status === 'conflict'
          ? 'Workspace changed elsewhere. Reopen Afterglow before making more edits.'
          : 'Couldn’t save changes. Your previous workspace is intact.'
      )
      return false
    }
    this.pending = undefined
    ++this.revision
    if (this.retry) {
      this.retry = 0
      this.report('')
    }
    return true
  }
}
