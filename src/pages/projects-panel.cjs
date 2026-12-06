/* Projects panel composition and rendering. */
const { createEffect, createSignal, onCleanup } = require("solid-js")
const {
  parseConfig, serializeConfig, togglePin, createSection, renameSection, removeSection,
  moveProject, reorderProject, reorderSection, createSessionGroup, renameSessionGroup, removeSessionGroup, moveSession,
  toggleCollapsed, setShow, setIde, groupProjects, groupSessions, basename, projectKey, sessionKey,
} = require("../entities/projects/config.cjs")

const PROJECT_COLORS = ["#e5484d", "#f76b15", "#f2b90c", "#30a46c", "#12a594", "#0091ff", "#6e56cf", "#ab4aba", "#e93d82", "#8d8d8d"]

function projectColor(project) {
  if (project && project.color) return project.color
  const seed = String((project && (project.key || project.name)) || "")
  let hash = 0
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return PROJECT_COLORS[hash % PROJECT_COLORS.length]
}

function colorVars(color) {
  return [
    `--tab-group-pill-bg: color-mix(in srgb, ${color} 16%, transparent)`,
    `--tab-group-pill-fg: ${color}`,
    `--tab-group-pill-border: color-mix(in srgb, ${color} 38%, transparent)`,
    `--tab-group-swatch: ${color}`,
  ].join("; ")
}

function initialOf(name) {
  const value = String(name || "").trim()
  return value ? value[0].toUpperCase() : "?"
}


const ICONS = {
  chevron: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 4l4 4-4 4" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevronDown: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  more: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/></svg>',
  plus: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" stroke="currentColor" stroke-linecap="round"/></svg>',
  refresh: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 3v3.5H9.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pin: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M9.5 2.5l4 4-2 1-3 3 .5 3-1 1-2-2-3 3-1-1 3-3-2-2 1-1 3 .5 3-3 1-2z" stroke="currentColor" stroke-linejoin="round"/></svg>',
  folder: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 2h4.5A1.5 1.5 0 0 1 14 6.5v5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5v-7z" stroke="currentColor" stroke-linejoin="round"/></svg>',
}

function el(tag, props, ...children) {
  const node = document.createElement(tag)
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null) continue
      if (key === "class") node.className = value
      else if (key === "text") node.textContent = value
      else if (key === "html") node.innerHTML = value
      else if (key === "style") node.style.cssText = value
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value)
      else node.setAttribute(key, value)
    }
  }
  for (const child of children.flat(4)) {
    if (child === undefined || child === null || child === false) continue
    node.append(child)
  }
  return node
}

function iconSvg(name) {
  return ICONS[name] || ""
}

function messageOf(cause) {
  return cause && cause.message ? String(cause.message) : String(cause)
}

function renderPanel(ctx, configStore) {
  const t = ctx.t
  const config = () => parseConfig(configStore.value && configStore.value.data)
  const updateConfig = (mutator) => {
    const next = mutator(config())
    configStore.set({ data: serializeConfig(next) })
  }

  const [projects, setProjects] = createSignal([])
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal("")
  const [sessions, setSessions] = createSignal({})
  const [expanded, setExpanded] = createSignal(new Set())
  const [query, setQuery] = createSignal("")
  const [menu, setMenu] = createSignal(undefined)

  const notify = (title, description, variant) => ctx.toast.show({ title, description, variant })

  let loadGeneration = 0

  const loadProjects = async () => {
    const generation = ++loadGeneration
    setLoading(true)
    setError("")
    const result = []
    const failures = []
    const unavailableServers = new Set()
    for (const id of ctx.servers.list()) {
      const server = ctx.servers.get(id)
      if (!server || !server.client) {
        unavailableServers.add(id)
        failures.push(`${id}: ${t("state.error")}`)
        continue
      }
      try {
        const list = await server.client.project.list()
        for (const project of list) {
          result.push({
            key: projectKey(server.id, project.id),
            id: project.id,
            name: project.name || basename(project.canonical),
            directory: project.canonical,
            color: project.icon && project.icon.color ? project.icon.color : undefined,
            icon: project.icon,
            server,
          })
        }
      } catch (cause) {
        unavailableServers.add(server.id)
        failures.push(`${server.name || server.id}: ${messageOf(cause)}`)
      }
    }
    if (generation !== loadGeneration) return
    const updatedKeys = new Set(result.map((project) => project.key))
    for (const previous of projects()) {
      if (unavailableServers.has(previous.server.id) && !updatedKeys.has(previous.key)) result.push(previous)
    }
    result.sort((left, right) => left.name.localeCompare(right.name))
    setProjects(result)
    setError(failures.join("; "))
    setLoading(false)
  }

  let serverSignature = ""
  createEffect(() => {
    const signature = ctx.servers.list().join("\n")
    if (signature === serverSignature) return
    serverSignature = signature
    void loadProjects()
  })

  const loadSessions = async (project, force) => {
    const current = sessions()[project.key]
    if (!force && current && !current.loading) return
    if (current && current.loading) return
    setSessions((previous) => ({ ...previous, [project.key]: { loading: true, items: (previous[project.key] && previous[project.key].items) || [] } }))
    try {
      const limit = 30
      const active = await project.server.client.session.list({ project: project.id, limit, order: "desc" })
      let data = active.data
      if (config().show.archived) {
        try {
          const archived = await project.server.client.session.list({ project: project.id, archived: true, limit, order: "desc" })
          data = [...data, ...archived.data]
        } catch {
          // Keep the active sessions if the archive request fails.
        }
      }
      const items = data.map((session) => ({ ...session, key: sessionKey(project.server.id, session.id) }))
      setSessions((previous) => ({ ...previous, [project.key]: { loading: false, items, error: undefined } }))
    } catch (cause) {
      setSessions((previous) => ({ ...previous, [project.key]: { loading: false, items: [], error: messageOf(cause) } }))
    }
  }

  const toggleProject = (project) => {
    const next = new Set(expanded())
    if (next.has(project.key)) next.delete(project.key)
    else {
      next.add(project.key)
      void loadSessions(project)
    }
    setExpanded(next)
  }

  const openSession = (project, session) => {
    ctx.tabs.open({ server: project.server.id, id: session.id }, { focus: true })
  }

  const deleteSession = async (project, session) => {
    const title = session.title || t("session.untitled")
    const confirmed = await ctx.dialogs.confirm({
      title: t("session.deleteTitle"),
      description: t("session.deleteConfirm", { title }),
      confirm: t("menu.delete"),
      danger: true,
    })
    if (!confirmed) return
    try {
      await project.server.client.session.remove({ sessionID: session.id })
      await loadSessions(project, true)
    } catch (cause) {
      notify(t("toast.failed"), messageOf(cause), "error")
    }
  }

  const toggleArchive = async (project, session) => {
    const archived = Boolean(session.time && session.time.archived)
    try {
      await project.server.client.session.update({ sessionID: session.id, archived: !archived })
      await loadSessions(project, true)
    } catch (cause) {
      notify(t("toast.failed"), messageOf(cause), "error")
    }
  }

  const refreshExpandedSessions = () => {
    const open = expanded()
    for (const project of projects()) if (open.has(project.key)) void loadSessions(project, true)
  }

  const newSession = async (project) => {
    try {
      const created = await project.server.client.session.create({ location: { directory: project.directory } })
      ctx.tabs.open({ server: project.server.id, id: created.id }, { focus: true })
      const next = new Set(expanded())
      next.add(project.key)
      setExpanded(next)
      void loadSessions(project, true)
    } catch (cause) {
      notify(t("toast.failed"), messageOf(cause), "error")
    }
  }

  const revealProject = async (project) => {
    if (!ctx.desktop) return notify(t("toast.desktopOnly"), t("toast.revealFailed"), "error")
    try {
      const opened = await ctx.desktop.reveal(project.directory)
      if (!opened) notify(t("toast.failed"), t("toast.revealFailed"), "error")
    } catch (cause) {
      notify(t("toast.failed"), messageOf(cause), "error")
    }
  }

  let ideCache
  const detectIde = async () => {
    if (ideCache !== undefined) return ideCache
    if (!ctx.desktop) return ""
    for (const app of ["code", "cursor", "zed", "windsurf", "idea", "webstorm"]) {
      try {
        if (await ctx.desktop.installed(app)) {
          ideCache = app
          return app
        }
      } catch {
        // Try the next app.
      }
    }
    ideCache = ""
    return ""
  }

  const openIde = async (project) => {
    if (!ctx.desktop) return notify(t("toast.desktopOnly"), t("toast.ideMissing"), "error")
    let app = config().ide || (await detectIde())
    if (!app) {
      const value = await ctx.dialogs.prompt({ title: t("ide.title"), description: t("ide.description"), placeholder: "code", value: "code" })
      if (!value) return notify(t("toast.failed"), t("toast.ideMissing"), "warning")
      app = value.trim()
      updateConfig((current) => setIde(current, app))
      ideCache = app
    }
    try {
      await ctx.desktop.launch(project.directory, app)
    } catch (cause) {
      notify(t("toast.failed"), messageOf(cause), "error")
    }
  }

  const setIdeDialog = async () => {
    const value = await ctx.dialogs.prompt({ title: t("ide.title"), description: t("ide.description"), placeholder: "code", value: config().ide })
    if (value === undefined) return
    updateConfig((current) => setIde(current, value))
    ideCache = undefined
  }

  const addSection = async () => {
    const name = await ctx.dialogs.prompt({ title: t("section.add"), placeholder: t("section.name") })
    if (!name || !name.trim()) return
    updateConfig((current) => createSection(current, name).config)
  }

  const renameSectionDialog = async (section) => {
    const name = await ctx.dialogs.prompt({ title: t("section.rename"), placeholder: t("section.name"), value: section.name })
    if (!name) return
    updateConfig((current) => renameSection(current, section.id, name))
  }

  const deleteSectionDialog = async (section) => {
    const confirmed = await ctx.dialogs.confirm({
      title: t("section.delete"),
      description: t("section.deleteConfirm", { name: section.name }),
      confirm: t("menu.delete"),
      danger: true,
    })
    if (!confirmed) return
    updateConfig((current) => removeSection(current, section.id))
  }

  const addGroup = async (project) => {
    const name = await ctx.dialogs.prompt({ title: t("group.add"), placeholder: t("group.name") })
    if (!name || !name.trim()) return
    updateConfig((current) => createSessionGroup(current, project.key, name).config)
  }

  const renameGroupDialog = async (project, group) => {
    const name = await ctx.dialogs.prompt({ title: t("group.rename"), placeholder: t("group.name"), value: group.name })
    if (!name) return
    updateConfig((current) => renameSessionGroup(current, project.key, group.id, name))
  }

  const deleteGroupDialog = async (project, group) => {
    const confirmed = await ctx.dialogs.confirm({
      title: t("group.delete"),
      description: t("group.deleteConfirm", { name: group.name }),
      confirm: t("menu.delete"),
      danger: true,
    })
    if (!confirmed) return
    updateConfig((current) => removeSessionGroup(current, project.key, group.id))
  }

  const openMenu = (items, x, y) => setMenu({ items, x, y })

  const projectMenu = (project) => {
    const current = config()
    const pinned = current.pinned.includes(project.key)
    const items = [
      { label: t("menu.newSession"), run: () => void newSession(project) },
      { label: t("menu.reveal"), run: () => void revealProject(project) },
      { label: t("menu.ide"), run: () => void openIde(project) },
      { separator: true },
      { label: pinned ? t("menu.unpin") : t("menu.pin"), run: () => updateConfig((value) => togglePin(value, project.key)) },
      { separator: true },
      { heading: true, label: t("section.moveTo") },
      { label: t("section.none"), run: () => updateConfig((value) => moveProject(value, project.key, "")) },
    ]
    for (const section of current.sections) {
      items.push({ label: section.name, run: () => updateConfig((value) => moveProject(value, project.key, section.id)) })
    }
    if (!current.sections.length) items.push({ label: t("settings.addSection"), run: () => void addSection() })
    return items
  }

  const sectionMenu = (section) => [
    { label: t("section.rename"), run: () => void renameSectionDialog(section) },
    { label: t("section.delete"), danger: true, run: () => void deleteSectionDialog(section) },
  ]

  const projectDrop = (event, targetKey, sectionId) => {
    const key = event.dataTransfer && event.dataTransfer.getData("text/opencode-project")
    if (!key || key === targetKey) return
    event.preventDefault()
    event.stopPropagation()
    updateConfig((value) => reorderProject(value, key, targetKey, sectionId || ""))
  }

  const moveProjectByKeyboard = (project, direction, current) => {
    const groups = groupProjects(projects(), current)
    const sectionId = current.pinned.includes(project.key) ? "" : current.projectSection[project.key] || ""
    const group = current.pinned.includes(project.key)
      ? groups.pinned
      : sectionId
        ? (groups.sections.find((entry) => entry.section.id === sectionId) || {}).projects || []
        : groups.unsorted
    const index = group.findIndex((item) => item.key === project.key)
    const targetIndex = index + direction
    if (index < 0 || targetIndex < 0 || targetIndex >= group.length) return
    const target = direction < 0 ? group[targetIndex].key : group[targetIndex + 1] && group[targetIndex + 1].key
    updateConfig((value) => {
      if (current.pinned.includes(project.key)) {
        const pinned = value.pinned.filter((key) => key !== project.key)
        const before = target ? pinned.indexOf(target) : -1
        pinned.splice(before < 0 ? pinned.length : before, 0, project.key)
        return { ...value, pinned }
      }
      return reorderProject(value, project.key, target, sectionId)
    })
  }

  const moveSectionByKeyboard = (section, direction, current) => {
    const index = current.sections.findIndex((item) => item.id === section.id)
    const targetIndex = index + direction
    if (index < 0 || targetIndex < 0 || targetIndex >= current.sections.length) return
    const target = direction < 0 ? current.sections[targetIndex].id : current.sections[targetIndex + 1] && current.sections[targetIndex + 1].id
    updateConfig((value) => reorderSection(value, section.id, target))
  }

  const groupMenu = (project, group) => [
    { label: t("group.rename"), run: () => void renameGroupDialog(project, group) },
    { label: t("group.delete"), danger: true, run: () => void deleteGroupDialog(project, group) },
  ]

  const sessionMenu = (project, session) => {
    const archived = Boolean(session.time && session.time.archived)
    return [
      { label: t("menu.open"), run: () => openSession(project, session) },
      { separator: true },
      { label: archived ? t("menu.unarchive") : t("menu.archive"), run: () => void toggleArchive(project, session) },
      { separator: true },
      { label: t("menu.delete"), danger: true, run: () => void deleteSession(project, session) },
    ]
  }

  const settingsMenu = () => {
    const current = config()
    return [
      {
        label: current.show.pinned ? t("settings.hidePinned") : t("settings.showPinned"),
        run: () => updateConfig((value) => setShow(value, "pinned", !value.show.pinned)),
      },
      {
        label: current.show.empty ? t("settings.hideEmpty") : t("settings.showEmpty"),
        run: () => updateConfig((value) => setShow(value, "empty", !value.show.empty)),
      },
      {
        label: current.show.archived ? t("settings.hideArchived") : t("settings.showArchived"),
        run: () => {
          updateConfig((value) => setShow(value, "archived", !value.show.archived))
          refreshExpandedSessions()
        },
      },
      { separator: true },
      { label: t("settings.open"), run: () => ctx.layout.settings("opencode-projects") },
      { label: t("settings.ide", { app: current.ide || t("settings.ideAuto") }), run: () => void setIdeDialog() },
      { label: t("settings.addSection"), run: () => void addSection() },
      { label: t("settings.refresh"), run: () => void loadProjects() },
    ]
  }

  const buttonAt = (event, items) => {
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    openMenu(items, rect.left, rect.bottom + 4)
  }

  const rowIcon = (name, className) => el("span", { class: className || "flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-muted", html: iconSvg(name) })

  const iconButton = (name, label, onClick, extraClass) =>
    el(
      "button",
      {
        type: "button",
        class: `flex size-8 shrink-0 items-center justify-center rounded-[6px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus ${extraClass || ""}`,
        title: label,
        "aria-label": label,
        onclick: onClick,
      },
      rowIcon(name, "flex size-4 items-center justify-center"),
    )

  const hint = (text, tone) =>
    el("div", { class: `px-3 py-2 text-[12px] ${tone === "error" ? "text-v2-text-text-danger" : "text-v2-text-text-faint"}`, text })

  const errorBlock = (message) => {
    const box = el("div", { class: "px-3 py-2" })
    box.append(el("div", { class: "text-[12px] text-v2-text-text-danger", text: t("state.error") }))
    if (message) box.append(el("div", { class: "mt-1 text-[11px] text-v2-text-text-faint", text: message }))
    box.append(
      el(
        "button",
        {
          type: "button",
          class: "mt-2 rounded-[6px] border border-v2-border-border-base px-2 py-1 text-[12px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover",
          onclick: () => void loadProjects(),
        },
        el("span", { text: t("state.retry") }),
      ),
    )
    return box
  }

  const relativeTime = (value) => {
    if (!value) return ""
    const seconds = Math.round((value - Date.now()) / 1000)
    const absolute = Math.abs(seconds)
    if (absolute < 60) return t("time.now")
    if (absolute < 3600) return t("time.minutes", { n: Math.round(seconds / 60) })
    if (absolute < 86400) return t("time.hours", { n: Math.round(seconds / 3600) })
    return t("time.days", { n: Math.round(seconds / 86400) })
  }

  const renderSession = (project, session) => {
    const row = el(
      "button",
      {
        type: "button",
        class: "flex w-full items-start gap-2 rounded-[6px] px-1.5 py-1 text-left hover:bg-v2-overlay-simple-overlay-hover",
        onclick: () => openSession(project, session),
      },
      el("span", { class: "mt-0.5 flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-muted", html: iconSvg("folder") }),
      el(
        "span",
        { class: "min-w-0 flex-1" },
        el("span", { class: "block truncate text-[12px] text-v2-text-text-base", text: session.title || t("session.untitled") }),
        el("span", { class: "block truncate text-[10px] text-v2-text-text-faint", text: relativeTime(session.time && session.time.updated) }),
      ),
    )
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault()
      event.stopPropagation()
      openMenu(sessionMenu(project, session), event.clientX, event.clientY)
    })
    return row
  }

  const renderSessions = (project) => {
    const state = sessions()[project.key]
    const box = el("div", { class: "mb-1 ml-3 border-l border-v2-border-border-base pl-2" })
    if (!state || state.loading) {
      box.append(hint(t("state.sessionsLoading")))
      return box
    }
    if (state.error) {
      box.append(hint(state.error, "error"))
      box.append(
        el(
          "button",
          {
            type: "button",
            class: "mt-1 rounded-[6px] px-1.5 py-0.5 text-[11px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover",
            onclick: () => void loadSessions(project, true),
          },
          el("span", { text: t("state.retry") }),
        ),
      )
      return box
    }
    if (!state.items.length) {
      box.append(hint(t("state.sessionsEmpty")))
      return box
    }

    const current = config()
    const groups = groupSessions(state.items, current, project.key)
    for (const group of groups) {
      if (group.custom || current.show.groups) {
        const header = el(
          "div",
          { class: "flex items-center gap-1 px-1 py-0.5" },
          el("span", { class: "min-w-0 flex-1 truncate text-[10px] uppercase tracking-wide text-v2-text-text-faint", text: group.custom ? group.name : t("group.recent") }),
          el("span", { class: "text-[10px] text-v2-text-text-faint", text: String(group.sessions.length) }),
        )
        if (group.custom) {
          header.append(
            iconButton("more", t("menu.more"), (event) => buttonAt(event, groupMenu(project, group)), "size-5"),
          )
        }
        box.append(header)
      }
      for (const session of group.sessions) box.append(renderSession(project, session))
    }

    box.append(
      el(
        "button",
        {
          type: "button",
          class: "mt-1 flex w-full items-center gap-1 rounded-[6px] px-1 py-0.5 text-left text-[11px] text-v2-text-text-faint hover:text-v2-text-text-base",
          onclick: () => void addGroup(project),
        },
        el("span", { class: "flex size-3 items-center justify-center", html: iconSvg("plus") }),
        el("span", { text: t("group.add") }),
      ),
    )
    return box
  }

  const renderProjectAvatar = (project, color) => {
    const icon = project.icon && (project.icon.override || project.icon.url)
    if (icon) return el("img", { src: icon, alt: "", class: "size-4 shrink-0 rounded-[3px] object-cover" })
    const paint = color || projectColor(project)
    return el("span", {
      class: "flex size-4 shrink-0 items-center justify-center rounded-[3px] text-[9px] font-medium",
      style: `background: color-mix(in srgb, ${paint} 18%, transparent); color: ${paint};`,
      text: initialOf(project.name),
    })
  }

  const renderNativeSession = (project, session, archived) => {
    const title = session.title || t("session.untitled")
    const row = el(
      "div",
      {
        class: "group/session flex h-8 w-full min-w-0 cursor-default select-none items-center rounded-[6px] px-2 text-[13px] leading-4 text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
        role: "button",
        tabindex: "0",
        title,
      },
      el("span", { class: "min-w-0 flex-1 truncate", text: title }),
    )
    if (archived) row.style.opacity = "0.65"
    let last = 0
    const open = () => {
      const now = Date.now()
      if (now - last < 250) return
      last = now
      openSession(project, session)
    }
    row.addEventListener("pointerup", (event) => {
      if (event.button === 0) open()
    })
    row.addEventListener("click", open)
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return
      event.preventDefault()
      openSession(project, session)
    })
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault()
      event.stopPropagation()
      openMenu(sessionMenu(project, session), event.clientX, event.clientY)
    })
    return row
  }

  const renderNativeSessions = (project, color) => {
    const state = sessions()[project.key]
    const box = el("div", { "data-tab-group-items": "" })
    if (!state || state.loading) {
      box.append(hint(t("state.sessionsLoading")))
      return box
    }
    if (state.error) {
      box.append(hint(state.error, "error"))
      box.append(
        el(
          "button",
          {
            type: "button",
            class: "mt-1 rounded-[6px] px-1.5 py-0.5 text-[11px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover",
            onclick: () => void loadSessions(project, true),
          },
          el("span", { text: t("state.retry") }),
        ),
      )
      return box
    }
    if (!state.items.length) {
      box.append(hint(t("state.sessionsEmpty")))
      return box
    }

    const active = []
    const archived = []
    for (const session of state.items) {
      if (session.time && session.time.archived) archived.push(session)
      else active.push(session)
    }
    for (const session of active) box.append(renderNativeSession(project, session))
    if (archived.length) {
      box.append(el("div", { class: "px-1.5 pb-0.5 pt-1 text-[10px] uppercase tracking-wide text-v2-text-text-faint", text: t("session.archived") }))
      for (const session of archived) box.append(renderNativeSession(project, session, true))
    }
    return box
  }

  const renderNativeProject = (project, current, expandedSet) => {
    const isExpanded = expandedSet.has(project.key)
    const color = projectColor(project)
    const rail = `color-mix(in srgb, ${color} 55%, transparent)`
    const box = el("div", { "data-tab-group": "", "data-orientation": "vertical", style: `--tab-group-rail: ${rail};` })
    const header = el("div", {
      draggable: "true",
      "data-tab-group-header": "",
      "data-orientation": "vertical",
      class: "group/group-row relative flex w-full min-w-0 shrink-0 select-none items-center gap-1.5 rounded-[6px]",
      style: colorVars(color),
    })
    header.addEventListener("dragstart", (event) => {
      if (event.dataTransfer) {
        event.dataTransfer.setData("text/opencode-project", project.key)
        event.dataTransfer.effectAllowed = "move"
      }
    })
    header.addEventListener("dragover", (event) => event.preventDefault())
    header.addEventListener("drop", (event) => {
      const ownerSection = current.pinned.includes(project.key) ? "" : current.projectSection[project.key] || ""
      projectDrop(event, project.key, ownerSection)
    })
    const main = el(
      "button",
      {
        type: "button",
          class: "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[6px] text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
      },
      el("span", { "data-tab-group-chip": "", class: "max-w-full min-w-0" }, el("span", { class: "min-w-0 truncate", dir: "auto", text: project.name })),
    )
    let downX
    let downY
    let lastToggle = 0
    const toggleOnce = () => {
      const now = Date.now()
      if (now - lastToggle < 250) return
      lastToggle = now
      toggleProject(project)
    }
    main.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return
      downX = event.clientX
      downY = event.clientY
    })
    main.addEventListener("pointerup", (event) => {
      if (event.button !== 0) return
      if (downX !== undefined && (Math.abs(event.clientX - downX) > 4 || Math.abs(event.clientY - downY) > 4)) return
      toggleOnce()
    })
    main.addEventListener("click", toggleOnce)
    main.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return
      event.preventDefault()
      toggleProject(project)
    })
    header.append(main)
    if (current.pinned.includes(project.key)) {
      header.append(el("span", { class: "flex size-3.5 shrink-0 items-center justify-center text-v2-icon-icon-muted", html: iconSvg("pin") }))
    }
    const create = iconButton("plus", t("menu.newSession"), (event) => {
      event.stopPropagation()
      void newSession(project)
    }, "size-5")
    create.style.opacity = "0"
    create.style.pointerEvents = "none"
    create.style.transition = "opacity 120ms"
    header.addEventListener("mouseenter", () => {
      create.style.opacity = "1"
      create.style.pointerEvents = "auto"
    })
    header.addEventListener("mouseleave", () => {
      create.style.opacity = "0"
      create.style.pointerEvents = "none"
    })
    header.append(create)
    const moveUp = iconButton("chevron", t("project.moveUp"), () => moveProjectByKeyboard(project, -1, current), "size-5")
    moveUp.setAttribute("aria-label", t("project.moveUp"))
    const moveDown = iconButton("chevronDown", t("project.moveDown"), () => moveProjectByKeyboard(project, 1, current), "size-5")
    moveDown.setAttribute("aria-label", t("project.moveDown"))
    header.append(moveUp, moveDown)
    header.append(iconButton("more", t("menu.more"), (event) => buttonAt(event, projectMenu(project)), "size-5"))
    // The app also uses tab-group-looking DOM; keep its handlers out of our row.
    for (const type of ["pointerdown", "mousedown", "click"]) header.addEventListener(type, (event) => event.stopPropagation())
    header.addEventListener("contextmenu", (event) => {
      event.preventDefault()
      event.stopPropagation()
      openMenu(projectMenu(project), event.clientX, event.clientY)
    })
    box.append(header)
    if (isExpanded) box.append(renderNativeSessions(project, color))
    return box
  }

  const renderSection = (id, title, items, current, expandedSet, section) => {
    const targetSection = section ? section.id : ""
    const box = el("div", {
      class: "mb-1",
      ondragover: (event) => event.preventDefault(),
      ondrop: (event) => projectDrop(event, undefined, targetSection),
    })
    const collapsed = Boolean(current.collapsed[id])
    const header = el(
      "div",
      {
        class: "group/section flex items-center gap-1 rounded-[6px] pr-1 hover:bg-v2-overlay-simple-overlay-hover",
        draggable: section ? "true" : undefined,
        ondragstart: section ? (event) => {
          if (event.dataTransfer) {
            event.dataTransfer.setData("text/opencode-section", section.id)
            event.dataTransfer.effectAllowed = "move"
          }
        } : undefined,
        ondragover: section ? (event) => event.preventDefault() : undefined,
        ondrop: section ? (event) => {
          const movedId = event.dataTransfer && event.dataTransfer.getData("text/opencode-section")
          if (!movedId || movedId === section.id) return
          event.preventDefault()
          event.stopPropagation()
          updateConfig((value) => reorderSection(value, movedId, section.id))
        } : undefined,
      },
      el(
        "button",
        {
          type: "button",
          class: "flex h-6 min-w-0 flex-1 items-center gap-1 rounded-[6px] px-1.5 text-left",
          onclick: () => updateConfig((value) => toggleCollapsed(value, id)),
        },
        el("span", { class: "flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-muted", html: collapsed ? iconSvg("chevron") : iconSvg("chevronDown") }),
        el("span", { class: "min-w-0 flex-1 truncate text-[11px] font-medium uppercase tracking-wide text-v2-text-text-muted", text: title }),
        el("span", { class: "text-[10px] text-v2-text-text-faint", text: String(items.length) }),
      ),
    )
    if (section) {
      const moveUp = iconButton("chevron", t("section.moveUp"), () => moveSectionByKeyboard(section, -1, current), "size-5")
      const moveDown = iconButton("chevronDown", t("section.moveDown"), () => moveSectionByKeyboard(section, 1, current), "size-5")
      header.append(moveUp, moveDown)
      header.append(iconButton("more", t("menu.more"), (event) => buttonAt(event, sectionMenu(section)), "size-5"))
    }
    box.append(header)
    if (!collapsed) {
      for (const project of items) box.append(renderNativeProject(project, current, expandedSet))
    }
    return box
  }

  const list = el("div", { class: "min-h-0 flex-1 overflow-y-auto px-1 pb-2", style: "min-height: 0; flex: 1; overflow-y: auto;" })

  createEffect(() => {
    const current = config()
    const all = projects()
    const q = query().trim().toLowerCase()
    const expandedSet = expanded()
    const loadingNow = loading()
    const errorNow = error()

    list.replaceChildren()

    if (loadingNow && !all.length) {
      list.append(hint(t("state.loading")))
      return
    }
    if (!all.length && errorNow) {
      list.append(errorBlock(errorNow))
      return
    }
    if (!all.length) {
      list.append(hint(t("state.empty")))
      return
    }

    const filtered = q ? all.filter((project) => project.name.toLowerCase().includes(q) || project.directory.toLowerCase().includes(q)) : all
    if (!filtered.length) {
      list.append(hint(t("state.noMatch")))
      return
    }

    const groups = groupProjects(filtered, current)
    if (groups.pinned.length) list.append(renderSection("pinned", t("section.pinned"), groups.pinned, current, expandedSet))
    for (const entry of groups.sections) list.append(renderSection(entry.section.id, entry.section.name, entry.projects, current, expandedSet, entry.section))
    if (groups.unsorted.length) list.append(renderSection("unsorted", t("section.unsorted"), groups.unsorted, current, expandedSet))

    if (errorNow) list.append(hint(t("state.partial"), "error"))
  })

  const search = el("input", {
    class: "h-7 w-full rounded-[6px] border border-v2-border-border-base bg-v2-background-bg-base px-2 text-[12px] text-v2-text-text-base placeholder:text-v2-text-text-faint focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
    placeholder: t("search.placeholder"),
    "aria-label": t("search.placeholder"),
    spellcheck: "false",
  })
  search.addEventListener("input", () => setQuery(search.value))

  const headerControls = []
  headerControls.push(
    el("div", {
      class: "min-w-0 flex-1 truncate px-1 text-[12px] font-medium text-v2-text-text-base",
      text: t("panel.title"),
    }),
  )
  headerControls.push(iconButton("refresh", t("settings.refresh"), () => void loadProjects()))
  headerControls.push(iconButton("plus", t("settings.addSection"), () => void addSection()))
  headerControls.push(iconButton("more", t("settings.menu"), (event) => buttonAt(event, settingsMenu())))

  const header = el(
    "div",
    { class: "flex shrink-0 flex-col gap-2 px-2 pb-1 pt-2", style: "flex-shrink: 0;" },
    el("div", { class: "flex items-center gap-2" }, ...headerControls),
    search || null,
  )

  const menuBox = el("div", {
    class: "fixed z-[2147483000] min-w-[200px] max-w-[280px] rounded-[8px] border border-v2-border-border-base p-1",
    style:
      "box-shadow: var(--v2-elevation-overlay); background: var(--v2-background-bg-layer-01); color: var(--v2-text-text-base); border-color: var(--v2-border-border-base);",
  })
  const overlay = el("div", {
    class: "fixed inset-0 z-[2147482999]",
    popover: "manual",
    style:
      "position: fixed; inset: 0; margin: 0; padding: 0; border: 0; max-width: none; max-height: none; width: 100vw; height: 100vh; background: transparent;",
  })
  overlay.append(menuBox)
  overlay.addEventListener("mousedown", (event) => {
    if (event.target === overlay) setMenu(undefined)
  })
  document.body.append(overlay)

  const canPopover = typeof overlay.showPopover === "function"
  if (!canPopover) overlay.style.display = "none"
  const showOverlay = () => {
    if (canPopover) {
      try {
        overlay.showPopover()
      } catch {
        // Already open or not connected.
      }
    } else {
      overlay.style.display = "block"
    }
  }
  const hideOverlay = () => {
    if (canPopover) {
      try {
        overlay.hidePopover()
      } catch {
        // Already closed.
      }
    } else {
      overlay.style.display = "none"
    }
  }
  overlay.addEventListener("toggle", (event) => {
    if (event.newState === "closed" && menu()) setMenu(undefined)
  })

  createEffect(() => {
    const current = menu()
    if (!current) {
      hideOverlay()
      menuBox.replaceChildren()
      return
    }
    showOverlay()
    menuBox.replaceChildren()
    for (const item of current.items) {
      if (item.separator) {
        menuBox.append(el("div", { class: "my-1 h-px bg-v2-border-border-base" }))
        continue
      }
      if (item.heading) {
        menuBox.append(el("div", { class: "px-2 py-1 text-[10px] uppercase tracking-wide text-v2-text-text-faint", text: item.label }))
        continue
      }
      const button = el(
        "button",
        {
          type: "button",
          class: "flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] hover:bg-v2-overlay-simple-overlay-hover",
          disabled: item.disabled ? "disabled" : undefined,
          onclick: () => {
            setMenu(undefined)
            item.run()
          },
        },
        item.label ? el("span", { class: "min-w-0 flex-1 truncate", text: item.label }) : null,
      )
      if (item.danger) button.style.color = "var(--v2-text-text-danger)"
      if (item.disabled) button.style.opacity = "0.5"
      menuBox.append(button)
    }
    menuBox.style.left = `${current.x}px`
    menuBox.style.top = `${current.y}px`
    const rect = menuBox.getBoundingClientRect()
    if (rect.left < 8) menuBox.style.left = "8px"
    if (rect.right > window.innerWidth - 8) menuBox.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`
    if (rect.bottom > window.innerHeight - 8) menuBox.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`
  })

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      if (menu()) setMenu(undefined)
      if (document.activeElement === search) search.blur()
    }
  }
  document.addEventListener("keydown", onKeyDown)
  onCleanup(() => {
    document.removeEventListener("keydown", onKeyDown)
    overlay.remove()
  })

  const root = el("div", {
    class: "flex h-full min-h-0 flex-col",
    style: "display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--v2-background-bg-base);",
  }, header, list)
  return root
}


module.exports = { renderPanel }
