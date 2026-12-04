/**
 * opencode-projects — a Projects side panel for OpenCode Desktop.
 *
 * Lists projects from every connected server, pins the ones you care about,
 * expands their recent sessions, and adds right-click actions: new session,
 * open in file manager, open in IDE, sections and session groups.
 *
 * GUI part only: data comes from ctx.servers / ctx.client in the window.
 */

const { Command, MenuItem, Panel, Plugin, SettingsPage, Style } = require("@opencode/plugin/gui")
const { Schema } = require("effect")
const { createComponent, createEffect, createSignal, onCleanup } = require("solid-js")

/* ---------------------------------------------------------------- config */

const DEFAULTS = {
  pinned: [],
  sections: [],
  projectSection: {},
  sessionGroups: {},
  sessionGroup: {},
  show: { pinned: true, recent: true, groups: true, empty: true, archived: false },
  collapsed: {},
  ide: "",
  left: true,
  leftCollapsed: false,
  recolor: true,
}

let idCounter = 0

function newId(prefix) {
  idCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`
}

function projectKey(serverId, projectId) {
  return `${serverId}\u0000${projectId}`
}

function sessionKey(serverId, sessionId) {
  return `${serverId}\u0000${sessionId}`
}

function normalizeConfig(raw) {
  const data = raw && typeof raw === "object" ? raw : {}
  const show = data.show && typeof data.show === "object" ? data.show : {}
  const projectSection = {}
  if (data.projectSection && typeof data.projectSection === "object") {
    for (const [key, value] of Object.entries(data.projectSection)) {
      if (typeof value === "string") projectSection[key] = value
    }
  }
  const sessionGroups = {}
  if (data.sessionGroups && typeof data.sessionGroups === "object") {
    for (const [key, value] of Object.entries(data.sessionGroups)) {
      if (!Array.isArray(value)) continue
      sessionGroups[key] = value
        .filter((group) => group && typeof group.id === "string" && typeof group.name === "string")
        .map((group) => ({ id: group.id, name: group.name }))
    }
  }
  const sessionGroup = {}
  if (data.sessionGroup && typeof data.sessionGroup === "object") {
    for (const [key, value] of Object.entries(data.sessionGroup)) {
      if (typeof value === "string") sessionGroup[key] = value
    }
  }
  const collapsed = {}
  if (data.collapsed && typeof data.collapsed === "object") {
    for (const [key, value] of Object.entries(data.collapsed)) {
      if (value === true) collapsed[key] = true
    }
  }
  return {
    pinned: Array.isArray(data.pinned) ? data.pinned.filter((item) => typeof item === "string") : [],
    sections: Array.isArray(data.sections)
      ? data.sections
          .filter((section) => section && typeof section.id === "string" && typeof section.name === "string")
          .map((section) => ({ id: section.id, name: section.name }))
      : [],
    projectSection,
    sessionGroups,
    sessionGroup,
    show: {
      pinned: show.pinned !== false,
      recent: show.recent !== false,
      groups: show.groups !== false,
      empty: show.empty !== false,
      archived: show.archived === true,
    },
    collapsed,
    ide: typeof data.ide === "string" ? data.ide : "",
    left: data.left !== false,
    leftCollapsed: data.leftCollapsed === true,
    recolor: data.recolor !== false,
  }
}

function parseConfig(text) {
  if (!text) return normalizeConfig(DEFAULTS)
  try {
    return normalizeConfig(JSON.parse(text))
  } catch {
    return normalizeConfig(DEFAULTS)
  }
}

function serializeConfig(config) {
  return JSON.stringify(normalizeConfig(config))
}

function togglePin(config, key) {
  const pinned = config.pinned.includes(key) ? config.pinned.filter((item) => item !== key) : [...config.pinned, key]
  return { ...config, pinned }
}

function createSection(config, name) {
  const title = String(name || "").trim()
  if (!title) return { config, section: undefined }
  const section = { id: newId("section"), name: title }
  return { config: { ...config, sections: [...config.sections, section] }, section }
}

function renameSection(config, id, name) {
  const title = String(name || "").trim()
  if (!title) return config
  return { ...config, sections: config.sections.map((section) => (section.id === id ? { ...section, name: title } : section)) }
}

function removeSection(config, id) {
  const projectSection = {}
  for (const [key, value] of Object.entries(config.projectSection)) {
    if (value !== id) projectSection[key] = value
  }
  const collapsed = { ...config.collapsed }
  delete collapsed[id]
  return { ...config, sections: config.sections.filter((section) => section.id !== id), projectSection, collapsed }
}

function moveProject(config, key, sectionId) {
  const projectSection = { ...config.projectSection }
  const exists = sectionId && config.sections.some((section) => section.id === sectionId)
  if (exists) projectSection[key] = sectionId
  else delete projectSection[key]
  return { ...config, projectSection }
}

function createSessionGroup(config, pkey, name) {
  const title = String(name || "").trim()
  if (!title) return { config, group: undefined }
  const group = { id: newId("group"), name: title }
  const groups = config.sessionGroups[pkey] || []
  return { config: { ...config, sessionGroups: { ...config.sessionGroups, [pkey]: [...groups, group] } }, group }
}

function renameSessionGroup(config, pkey, groupId, name) {
  const title = String(name || "").trim()
  if (!title) return config
  const groups = (config.sessionGroups[pkey] || []).map((group) => (group.id === groupId ? { ...group, name: title } : group))
  return { ...config, sessionGroups: { ...config.sessionGroups, [pkey]: groups } }
}

function removeSessionGroup(config, pkey, groupId) {
  const groups = (config.sessionGroups[pkey] || []).filter((group) => group.id !== groupId)
  const sessionGroup = {}
  for (const [key, value] of Object.entries(config.sessionGroup)) {
    if (value !== groupId) sessionGroup[key] = value
  }
  return { ...config, sessionGroups: { ...config.sessionGroups, [pkey]: groups }, sessionGroup }
}

function moveSession(config, key, groupId) {
  const sessionGroup = { ...config.sessionGroup }
  if (groupId) sessionGroup[key] = groupId
  else delete sessionGroup[key]
  return { ...config, sessionGroup }
}

function toggleCollapsed(config, id) {
  const collapsed = { ...config.collapsed }
  if (collapsed[id]) delete collapsed[id]
  else collapsed[id] = true
  return { ...config, collapsed }
}

function setShow(config, key, value) {
  return { ...config, show: { ...config.show, [key]: value } }
}

function setIde(config, ide) {
  return { ...config, ide: String(ide || "").trim() }
}

function setLeft(config, value) {
  return { ...config, left: value !== false }
}

function setLeftCollapsed(config, value) {
  return { ...config, leftCollapsed: value === true }
}

/**
 * Split projects into pinned, configured sections and unsorted projects.
 * A pinned project is listed only under Pinned while pinning is shown.
 */
function groupProjects(projects, config) {
  const pinned = new Set(config.pinned)
  const showPinned = config.show.pinned
  const pinnedProjects = showPinned ? projects.filter((project) => pinned.has(project.key)) : []
  const rest = showPinned ? projects.filter((project) => !pinned.has(project.key)) : projects
  const known = new Set(config.sections.map((section) => section.id))
  const sections = config.sections.map((section) => ({
    section,
    projects: rest.filter((project) => config.projectSection[project.key] === section.id),
  }))
  const unsorted = rest.filter((project) => !known.has(config.projectSection[project.key]))
  return {
    pinned: pinnedProjects,
    sections: config.show.empty ? sections : sections.filter((section) => section.projects.length > 0),
    unsorted,
  }
}

/** Split a project's sessions into manual groups plus the ungrouped Recent list. */
function groupSessions(sessions, config, pkey) {
  const groups = config.sessionGroups[pkey] || []
  const byGroup = new Map(groups.map((group) => [group.id, []]))
  const recent = []
  for (const session of sessions) {
    const groupId = config.sessionGroup[session.key]
    if (groupId && byGroup.has(groupId)) byGroup.get(groupId).push(session)
    else recent.push(session)
  }
  const out = []
  if (config.show.recent) out.push({ id: "recent", name: "Recent", sessions: recent, custom: false })
  for (const group of groups) out.push({ id: group.id, name: group.name, sessions: byGroup.get(group.id), custom: true })
  return out
}

function basename(path) {
  const value = String(path || "")
  const parts = value.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] || value
}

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


/* ------------------------------------------------------------------ i18n */

const i18n = {
  en: {
    "panel.title": "Projects",
    "groups.label": "Groups",
    "command.title": "Open Projects",
    "settings.page.title": "Projects",
    "settings.page.description": "Left sidebar, tab groups and session behavior.",
    "settings.section.sidebar": "Left sidebar",
    "settings.section.groups": "Tab groups",
    "settings.section.sessions": "Sessions",
    "settings.left.title": "Pinned block",
    "settings.left.description": "Show pinned projects in the left sidebar.",
    "settings.recolor.title": "Recolor tab groups",
    "settings.recolor.description": "Use project colors for the built-in tab groups.",
    "settings.archived.title": "Show archived sessions",
    "settings.archived.description": "Show the archive in the full Projects panel. The left block never shows it.",
    "settings.ide.title": "IDE",
    "settings.ide.description": "App name or path used by Open in IDE.",
    "settings.open": "Settings…",
    "command.settings.title": "Projects settings",
    "command.settings.description": "Configure the left sidebar and tab groups",
    "command.description": "Projects, pins and recent sessions",
    "search.placeholder": "Search projects",
    "state.loading": "Loading…",
    "state.empty": "No projects yet",
    "state.noMatch": "Nothing matches",
    "state.error": "Could not load projects",
    "state.partial": "Some servers did not answer",
    "state.retry": "Retry",
    "state.sessionsEmpty": "No sessions yet",
    "state.sessionsLoading": "Loading sessions…",
    "section.pinned": "Pinned",
    "section.unsorted": "All projects",
    "section.add": "New section",
    "section.name": "Section name",
    "section.rename": "Rename section",
    "section.delete": "Delete section",
    "section.deleteConfirm": "Delete “{{name}}”? Its projects stay.",
    "section.none": "No section",
    "section.moveTo": "Move to section",
    "group.add": "New group",
    "group.name": "Group name",
    "group.rename": "Rename group",
    "group.delete": "Delete group",
    "group.deleteConfirm": "Delete “{{name}}”? Its sessions return to Recent.",
    "group.recent": "Recent",
    "group.moveSession": "Move to group",
    "menu.newSession": "New session",
    "menu.reveal": "Open in file manager",
    "menu.ide": "Open in IDE",
    "menu.pin": "Pin project",
    "menu.unpin": "Unpin project",
    "menu.open": "Open",
    "menu.archive": "Archive",
    "menu.unarchive": "Unarchive",
    "menu.rename": "Rename",
    "menu.delete": "Delete",
    "menu.more": "Actions",
    "settings.menu": "Panel settings",
    "settings.showPinned": "Show pinned",
    "settings.hidePinned": "Hide pinned",
    "settings.showRecent": "Show recent sessions",
    "settings.hideRecent": "Hide recent sessions",
    "settings.showGroups": "Show session groups",
    "settings.hideGroups": "Hide session groups",
    "settings.showEmpty": "Show empty sections",
    "settings.hideEmpty": "Hide empty sections",
    "settings.showArchived": "Show archived",
    "settings.hideArchived": "Hide archived",
    "settings.ide": "IDE: {{app}}",
    "settings.ideAuto": "auto",
    "settings.addSection": "New section…",
    "settings.refresh": "Refresh",
    "settings.hideLeft": "Hide pinned block",
    "settings.showLeft": "Show pinned block",
    "settings.collapsePinned": "Collapse pinned",
    "settings.expandPinned": "Expand pinned",
    "settings.openPanel": "Open full panel",
    "left.empty": "Right-click a project below to pin it",
    "section.other": "Other",
    "ide.title": "IDE command",
    "ide.description": "App name or path, for example code, cursor, zed.",
    "toast.failed": "Could not do that",
    "toast.ideMissing": "No IDE found. Set one in the panel menu.",
    "toast.revealFailed": "Could not open the folder",
    "toast.desktopOnly": "Only available in the desktop app",
    "session.untitled": "Untitled session",
    "session.archived": "Archived",
    "session.deleteTitle": "Delete session?",
    "session.deleteConfirm": "Delete “{{title}}”? This cannot be undone.",
    "time.now": "now",
    "time.minutes": "{{n}}m",
    "time.hours": "{{n}}h",
    "time.days": "{{n}}d",
  },
  ru: {
    "panel.title": "Проекты",
    "groups.label": "Группы",
    "command.title": "Открыть проекты",
    "settings.page.title": "Проекты",
    "settings.page.description": "Левая панель, группы вкладок и сессии.",
    "settings.section.sidebar": "Левая панель",
    "settings.section.groups": "Группы вкладок",
    "settings.section.sessions": "Сессии",
    "settings.left.title": "Блок Pinned",
    "settings.left.description": "Показывать закреплённые проекты в левой панели.",
    "settings.recolor.title": "Перекрашивать группы вкладок",
    "settings.recolor.description": "Использовать цвета проектов для штатных групп вкладок.",
    "settings.archived.title": "Показывать архивные сессии",
    "settings.archived.description": "Показывать архив в полной панели Projects. Слева архив не показывается.",
    "settings.ide.title": "IDE",
    "settings.ide.description": "Имя приложения или путь для «Открыть в IDE».",
    "settings.open": "Настройки…",
    "command.settings.title": "Настройки проектов",
    "command.settings.description": "Настроить левую панель и группы вкладок",
    "command.description": "Проекты, закреплённые и недавние сессии",
    "search.placeholder": "Поиск проектов",
    "state.loading": "Загрузка…",
    "state.empty": "Проектов пока нет",
    "state.noMatch": "Ничего не найдено",
    "state.error": "Не удалось загрузить проекты",
    "state.partial": "Часть серверов не ответила",
    "state.retry": "Повторить",
    "state.sessionsEmpty": "Сессий пока нет",
    "state.sessionsLoading": "Загружаю сессии…",
    "section.pinned": "Закреплённые",
    "section.unsorted": "Все проекты",
    "section.add": "Новая секция",
    "section.name": "Название секции",
    "section.rename": "Переименовать секцию",
    "section.delete": "Удалить секцию",
    "section.deleteConfirm": "Удалить «{{name}}»? Проекты останутся.",
    "section.none": "Без секции",
    "section.moveTo": "Переместить в секцию",
    "group.add": "Новая группа",
    "group.name": "Название группы",
    "group.rename": "Переименовать группу",
    "group.delete": "Удалить группу",
    "group.deleteConfirm": "Удалить «{{name}}»? Сессии вернутся в «Недавние».",
    "group.recent": "Недавние",
    "group.moveSession": "Переместить в группу",
    "menu.newSession": "Новая сессия",
    "menu.reveal": "Открыть в проводнике",
    "menu.ide": "Открыть в IDE",
    "menu.pin": "Закрепить проект",
    "menu.unpin": "Открепить проект",
    "menu.open": "Открыть",
    "menu.archive": "В архив",
    "menu.unarchive": "Из архива",
    "menu.rename": "Переименовать",
    "menu.delete": "Удалить",
    "menu.more": "Действия",
    "settings.menu": "Настройки панели",
    "settings.showPinned": "Показывать закреплённые",
    "settings.hidePinned": "Скрыть закреплённые",
    "settings.showRecent": "Показывать недавние сессии",
    "settings.hideRecent": "Скрыть недавние сессии",
    "settings.showGroups": "Показывать группы сессий",
    "settings.hideGroups": "Скрыть группы сессий",
    "settings.showEmpty": "Показывать пустые секции",
    "settings.hideEmpty": "Скрыть пустые секции",
    "settings.showArchived": "Показывать архив",
    "settings.hideArchived": "Скрыть архив",
    "settings.ide": "IDE: {{app}}",
    "settings.ideAuto": "авто",
    "settings.addSection": "Новая секция…",
    "settings.refresh": "Обновить",
    "settings.hideLeft": "Скрыть блок Pinned",
    "settings.showLeft": "Показать блок Pinned",
    "settings.collapsePinned": "Свернуть Pinned",
    "settings.expandPinned": "Развернуть Pinned",
    "settings.openPanel": "Открыть полную панель",
    "left.empty": "ПКМ по проекту ниже, чтобы закрепить",
    "section.other": "Другие",
    "ide.title": "Команда IDE",
    "ide.description": "Имя приложения или путь, например code, cursor, zed.",
    "toast.failed": "Не получилось",
    "toast.ideMissing": "IDE не найден. Укажите его в меню панели.",
    "toast.revealFailed": "Не удалось открыть папку",
    "toast.desktopOnly": "Доступно только в Desktop",
    "session.untitled": "Сессия без названия",
    "session.archived": "Архив",
    "session.deleteTitle": "Удалить сессию?",
    "session.deleteConfirm": "Удалить «{{title}}»? Это нельзя отменить.",
    "time.now": "сейчас",
    "time.minutes": "{{n}}м",
    "time.hours": "{{n}}ч",
    "time.days": "{{n}}д",
  },
}

/* ------------------------------------------------------------------ ui */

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

function renderPanel(ctx, configStore, options) {
  const compact = Boolean(options && options.compact)
  const stockRows = Boolean(options && options.stockRows)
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
    for (const id of ctx.servers.list()) {
      const server = ctx.servers.get(id)
      if (!server || !server.client) continue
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
        failures.push(`${server.name || server.id}: ${messageOf(cause)}`)
      }
    }
    if (generation !== loadGeneration) return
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
      const limit = compact ? 5 : 30
      const active = await project.server.client.session.list({ project: project.id, limit, order: "desc" })
      let data = active.data
      if (!compact && config().show.archived) {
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
    if (compact) {
      return [
        {
          label: current.leftCollapsed ? t("settings.expandPinned") : t("settings.collapsePinned"),
          run: () => updateConfig((value) => setLeftCollapsed(value, !value.leftCollapsed)),
        },
        { label: t("settings.hideLeft"), run: () => updateConfig((value) => setLeft(value, false)) },
        { label: t("settings.openPanel"), run: () => openProjects(ctx) },
        { label: t("settings.open"), run: () => ctx.layout.settings("opencode-projects") },
        { separator: true },
        { label: t("settings.open"), run: () => ctx.layout.settings("opencode-projects") },
      { label: t("settings.ide", { app: current.ide || t("settings.ideAuto") }), run: () => void setIdeDialog() },
        { label: t("settings.addSection"), run: () => void addSection() },
        { label: t("settings.refresh"), run: () => void loadProjects() },
      ]
    }
    return [
      {
        label: current.left ? t("settings.hideLeft") : t("settings.showLeft"),
        run: () => updateConfig((value) => setLeft(value, !value.left)),
      },
      { separator: true },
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
        class: `flex size-6 shrink-0 items-center justify-center rounded-[6px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover ${extraClass || ""}`,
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
        class: "group/session flex h-7 w-full min-w-0 cursor-default select-none items-center rounded-[6px] px-1.5 text-[13px] leading-4 text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover",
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
    if (compact && active.length) {
      box.append(
        el("div", {
          class: "px-1.5 pb-0.5 pt-1 text-[10px] uppercase tracking-wide text-v2-text-text-faint",
          text: `${t("group.recent")} ${active.length}`,
        }),
      )
    }
    for (const session of active) box.append(renderNativeSession(project, session))
    if (archived.length && !compact) {
      box.append(el("div", { class: "px-1.5 pb-0.5 pt-1 text-[10px] uppercase tracking-wide text-v2-text-text-faint", text: t("session.archived") }))
      for (const session of archived) box.append(renderNativeSession(project, session, true))
    }
    return box
  }

  const renderNativeProject = (project, current, expandedSet, options) => {
    const isExpanded = expandedSet.has(project.key)
    const color = projectColor(project)
    const rail = `color-mix(in srgb, ${color} 55%, transparent)`
    const box = el("div", { "data-tab-group": "", "data-orientation": "vertical", style: `--tab-group-rail: ${rail};` })
    const header = el("div", {
      "data-tab-group-header": "",
      "data-orientation": "vertical",
      class: "group/group-row relative flex w-full min-w-0 shrink-0 select-none items-center gap-1.5 rounded-[6px]",
      style: colorVars(color),
    })
    const main = el(
      "button",
      {
        type: "button",
        class: "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[6px] text-start focus-visible:-outline-offset-2",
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
    if (options && options.showPin && current.pinned.includes(project.key)) {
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

  const renderProject = (project, current, expandedSet) => {
    const isExpanded = expandedSet.has(project.key)
    const pinned = current.pinned.includes(project.key)
    const row = el("div", {
      class: "group/project flex items-center gap-1 rounded-[6px] pr-1 hover:bg-v2-overlay-simple-overlay-hover",
    })
    const main = el(
      "button",
      {
        type: "button",
        class: "flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-[6px] px-1.5 text-left",
        onclick: () => toggleProject(project),
      },
      el("span", { class: "flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-muted", html: isExpanded ? iconSvg("chevronDown") : iconSvg("chevron") }),
      el("span", { class: "flex size-4 shrink-0 items-center justify-center", style: project.color ? `color:${project.color}` : "", html: iconSvg("folder") }),
      el("span", { class: "min-w-0 flex-1 truncate text-[13px] text-v2-text-text-base", text: project.name }),
    )
    if (pinned) main.append(el("span", { class: "flex size-3.5 shrink-0 items-center justify-center text-v2-icon-icon-muted", html: iconSvg("pin") }))
    row.append(main)
    row.append(iconButton("more", t("menu.more"), (event) => buttonAt(event, projectMenu(project)), "size-5"))
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault()
      event.stopPropagation()
      openMenu(projectMenu(project), event.clientX, event.clientY)
    })

    const box = el("div", null, row)
    if (isExpanded) box.append(renderSessions(project))
    return box
  }

  const renderSection = (id, title, items, current, expandedSet, section, compact) => {
    const box = el("div", { class: "mb-1" })
    const collapsed = Boolean(current.collapsed[id])
    const header = el(
      "div",
      { class: "group/section flex items-center gap-1 rounded-[6px] pr-1 hover:bg-v2-overlay-simple-overlay-hover" },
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
      header.append(iconButton("more", t("menu.more"), (event) => buttonAt(event, sectionMenu(section)), "size-5"))
    }
    box.append(header)
    if (!collapsed) {
      for (const project of items) box.append(renderNativeProject(project, current, expandedSet, { showPin: !compact }))
    }
    return box
  }

  const list = el("div", { class: "min-h-0 flex-1 overflow-y-auto px-1 pb-2", style: "min-height: 0; flex: 1; overflow-y: auto;" })

  createEffect(() => {
    const current = config()
    const all = projects()
    const q = compact ? "" : query().trim().toLowerCase()
    const expandedSet = expanded()
    const loadingNow = loading()
    const errorNow = error()

    list.replaceChildren()

    if (compact) {
      if (!current.left || current.leftCollapsed) return
      if (loadingNow && !all.length) {
        list.append(hint(t("state.loading")))
        return
      }
      if (!all.length && errorNow) {
        list.append(errorBlock(errorNow))
        return
      }
      const pinned = all.filter((project) => current.pinned.includes(project.key))
      if (!pinned.length) {
        list.append(hint(t("left.empty")))
        return
      }
      const sections = current.sections
        .map((section) => ({ section, projects: pinned.filter((project) => current.projectSection[project.key] === section.id) }))
        .filter((entry) => entry.projects.length)
      const assigned = new Set(sections.flatMap((entry) => entry.projects.map((project) => project.key)))
      const other = pinned.filter((project) => !assigned.has(project.key))
      for (const entry of sections) list.append(renderSection(entry.section.id, entry.section.name, entry.projects, current, expandedSet, entry.section, true))
      if (other.length) {
        if (sections.length) list.append(renderSection("left-other", t("section.other"), other, current, expandedSet, undefined, true))
        else for (const project of other) list.append(renderNativeProject(project, current, expandedSet, { showPin: false }))
      }
      if (errorNow) list.append(hint(t("state.partial"), "error"))
      return
    }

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

  const search = compact
    ? undefined
    : el("input", {
        class: "h-7 w-full rounded-[6px] bg-v2-overlay-simple-overlay-hover px-2 text-[13px] text-v2-text-text-base placeholder:text-v2-text-text-faint focus:outline-none",
        placeholder: t("search.placeholder"),
        spellcheck: "false",
      })
  if (search) search.addEventListener("input", () => setQuery(search.value))

  const headerControls = []
  if (compact) {
    const collapsed = config().leftCollapsed
    headerControls.push(
      el(
        "button",
        {
          type: "button",
          class: "flex h-6 min-w-0 flex-1 items-center gap-1 rounded-[6px] px-1 text-left hover:bg-v2-overlay-simple-overlay-hover",
          title: collapsed ? t("settings.expandPinned") : t("settings.collapsePinned"),
          onclick: () => updateConfig((value) => setLeftCollapsed(value, !value.leftCollapsed)),
        },
        el("span", { class: "flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-muted", html: collapsed ? iconSvg("chevron") : iconSvg("chevronDown") }),
        el("span", { class: "min-w-0 flex-1 truncate text-[13px] font-medium text-v2-text-text-base", text: t("section.pinned") }),
      ),
    )
  } else {
    headerControls.push(
      el("div", {
        class: "min-w-0 flex-1 truncate px-1 text-[13px] font-medium text-v2-text-text-base",
        text: t("panel.title"),
      }),
    )
  }
  headerControls.push(iconButton("refresh", t("settings.refresh"), () => void loadProjects()))
  if (!compact) headerControls.push(iconButton("plus", t("settings.addSection"), () => void addSection()))
  headerControls.push(iconButton("more", t("settings.menu"), (event) => buttonAt(event, settingsMenu())))

  const header = el(
    "div",
    { class: compact ? "flex shrink-0 flex-col gap-1 px-0.5 pb-1 pt-0.5" : "flex shrink-0 flex-col gap-1.5 px-2 pb-1 pt-2", style: "flex-shrink: 0;" },
    el("div", { class: "flex items-center gap-1" }, ...headerControls),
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

  const PROJECT_COLOR_PROPS = [
    "--tab-group-pill-bg",
    "--tab-group-pill-fg",
    "--tab-group-pill-border",
    "--tab-group-swatch",
    "--tab-group-rail",
  ]
  const paintedNativeGroups = new WeakSet()
  const paintNativeGroups = (list) => {
    if (!config().recolor) {
      for (const group of document.querySelectorAll("[data-tab-group]")) {
        if (group.closest("[data-opencode-projects]")) continue
        for (const prop of PROJECT_COLOR_PROPS) group.style.removeProperty(prop)
      }
      return
    }
    const byName = new Map()
    for (const project of list) {
      byName.set(project.name, project)
      const base = basename(project.directory)
      if (!byName.has(base)) byName.set(base, project)
    }
    for (const group of document.querySelectorAll("[data-tab-group]")) {
      if (group.closest("[data-opencode-projects]")) continue
      const chip = group.querySelector("[data-tab-group-chip]")
      const name = chip ? (chip.textContent || "").trim() : ""
      const project = byName.get(name)
      if (!project) {
        if (paintedNativeGroups.has(group)) {
          for (const prop of PROJECT_COLOR_PROPS) {
            if (group.style.getPropertyValue(prop) !== "") group.style.removeProperty(prop)
          }
          paintedNativeGroups.delete(group)
        }
        continue
      }
      const color = projectColor(project)
      const assign = (property, value) => {
        if (group.style.getPropertyValue(property) !== value) group.style.setProperty(property, value)
      }
      assign("--tab-group-pill-bg", `color-mix(in srgb, ${color} 16%, transparent)`)
      assign("--tab-group-pill-fg", color)
      assign("--tab-group-pill-border", `color-mix(in srgb, ${color} 38%, transparent)`)
      assign("--tab-group-swatch", color)
      assign("--tab-group-rail", `color-mix(in srgb, ${color} 55%, transparent)`)
      paintedNativeGroups.add(group)
    }
  }

  if (stockRows) {
    createEffect(() => {
      paintNativeGroups(projects())
    })
    const seenRows = new WeakSet()
    const scanStockRows = () => {
      paintNativeGroups(projects())
      for (const row of document.querySelectorAll('[data-slot="sidebar-project-row"]')) {
        if (seenRows.has(row)) continue
        seenRows.add(row)
        row.addEventListener("contextmenu", (event) => {
          const button = row.querySelector("button")
          const text = ((button && button.textContent) || row.textContent || "").trim()
          if (!text) return
          const matches = projects().filter((project) => project.name === text || basename(project.directory) === text)
          if (!matches.length) return
          event.preventDefault()
          event.stopPropagation()
          openMenu(projectMenu(matches[0]), event.clientX, event.clientY)
        }, true)
      }
    }
    let scanScheduled = false
    const scheduleScan = () => {
      if (scanScheduled) return
      scanScheduled = true
      requestAnimationFrame(() => {
        scanScheduled = false
        scanStockRows()
      })
    }
    const stockObserver = new MutationObserver(scheduleScan)
    stockObserver.observe(document.body, { childList: true, subtree: true })
    scanStockRows()
    onCleanup(() => stockObserver.disconnect())
  }

  const root = el("div", { class: compact ? "flex max-h-[45vh] min-h-0 shrink-0 flex-col" : "flex h-full min-h-0 flex-col", style: compact ? "display: flex; flex-direction: column; max-height: 45vh; min-height: 0; flex-shrink: 0;" : "display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--v2-background-bg-base);" }, header, list)
  root.setAttribute("data-opencode-projects", compact ? "left" : "panel")
  if (compact) {
    createEffect(() => {
      root.style.display = config().left ? "flex" : "none"
    })
  }
  return root
}

/* ---------------------------------------------------------------- plugin */

function renderSettings(ctx, configStore) {
  const config = () => parseConfig(configStore.value && configStore.value.data)
  const update = (mutator) => configStore.set({ data: serializeConfig(mutator(config())) })
  const row = (id, title, description, getValue, setValue) =>
    createComponent(ctx.ui.SettingsRow, {
      id,
      title,
      description,
      children: createComponent(ctx.ui.Switch, {
        label: title,
        hideLabel: true,
        get checked() {
          return getValue()
        },
        onChange: setValue,
      }),
    })
  const chooseIde = async () => {
    const value = await ctx.dialogs.prompt({
      title: ctx.t("ide.title"),
      description: ctx.t("ide.description"),
      placeholder: "code",
      value: config().ide,
    })
    if (value === undefined) return
    update((current) => setIde(current, value))
  }
  const ideRow = createComponent(ctx.ui.SettingsRow, {
    id: "ide",
    title: ctx.t("settings.ide.title"),
    description: ctx.t("settings.ide.description"),
    children: createComponent(ctx.ui.Button, {
      variant: "neutral",
      size: "small",
      onClick: chooseIde,
      get children() {
        return config().ide || ctx.t("settings.ideAuto")
      },
    }),
  })

  return createComponent(ctx.ui.SettingsLayout, {
    title: ctx.t("settings.page.title"),
    description: ctx.t("settings.page.description"),
    children: [
      createComponent(ctx.ui.SettingsSection, {
        title: ctx.t("settings.section.sidebar"),
        children: [
          row("left", ctx.t("settings.left.title"), ctx.t("settings.left.description"), () => config().left, (checked) => update((current) => setLeft(current, checked))),
        ],
      }),
      createComponent(ctx.ui.SettingsSection, {
        title: ctx.t("settings.section.groups"),
        children: [
          row("recolor", ctx.t("settings.recolor.title"), ctx.t("settings.recolor.description"), () => config().recolor, (checked) =>
            update((current) => ({ ...current, recolor: checked })),
          ),
        ],
      }),
      createComponent(ctx.ui.SettingsSection, {
        title: ctx.t("settings.section.sessions"),
        children: [
          row("archived", ctx.t("settings.archived.title"), ctx.t("settings.archived.description"), () => config().show.archived, (checked) =>
            update((current) => setShow(current, "archived", checked)),
          ),
          ideRow,
        ],
      }),
    ],
  })
}

function openProjects(ctx) {
  const session = ctx.sessions.current() || ctx.sessions.list()[0]
  if (!session) {
    ctx.toast.show({ title: ctx.t("panel.title"), description: ctx.t("state.empty"), variant: "warning" })
    return
  }
  const key = `${ctx.id}:projects`
  if (!ctx.layout.side.opened(session)) ctx.layout.side.toggle(session)
  ctx.layout.open(key, session, { tab: "select" })
}

function mountHomeProjectMenu(ctx, configStore) {
  const config = () => parseConfig(configStore.value && configStore.value.data)
  let projects = []
  const load = async () => {
    const next = []
    for (const id of ctx.servers.list()) {
      const server = ctx.servers.get(id)
      if (!server) continue
      try {
        const list = await server.client.project.list()
        for (const project of list) {
          next.push({
            key: projectKey(server.id, project.id),
            name: project.name || basename(project.canonical),
            directory: project.canonical,
          })
        }
      } catch {
        // Skip a server that does not answer.
      }
    }
    projects = next
  }
  let serverSignature = ""
  createEffect(() => {
    const signature = ctx.servers.list().join("\n")
    if (signature === serverSignature) return
    serverSignature = signature
    void load()
  })

  let pending
  const onContextMenu = (event) => {
    const target = event.target
    if (!target || typeof target.closest !== "function") return
    const label = target.closest('[data-slot="home-row-label"]')
    if (!label) return
    if (!label.closest('[data-slot="home-projects-scroll"], [data-slot="home-projects-viewport"]')) return
    const name = (label.textContent || "").trim()
    if (!name) return
    pending = { name, at: Date.now() }
  }

  const inject = (menu) => {
    if (!pending) return
    const project = projects.find((item) => item.name === pending.name || basename(item.directory) === pending.name)
    if (!project) return
    if (menu.querySelector("[data-opencode-projects-pin]")) {
      pending = undefined
      return
    }
    const items = menu.querySelectorAll('[data-component="menu-v2-item"], [role="menuitem"]')
    const template = items[items.length - 1]
    let item
    if (template) {
      item = template.cloneNode(true)
      item.querySelectorAll('[data-slot="menu-v2-item-indicator"],[data-slot="menu-v2-item-badge"],[data-slot="menu-v2-item-shortcut"]').forEach((node) => node.remove())
      item.removeAttribute("data-highlighted")
      item.removeAttribute("aria-checked")
    } else {
      item = document.createElement("div")
      item.setAttribute("data-component", "menu-v2-item")
      item.setAttribute("role", "menuitem")
    }
    const content = item.querySelector('[data-slot="menu-v2-item-content"]') || item
    const pinned = config().pinned.includes(project.key)
    content.textContent = pinned ? ctx.t("menu.unpin") : ctx.t("menu.pin")
    item.setAttribute("data-opencode-projects-pin", "true")
    item.addEventListener("pointerenter", () => {
      for (const node of menu.querySelectorAll("[data-highlighted]")) node.removeAttribute("data-highlighted")
      item.setAttribute("data-highlighted", "")
    })
    item.addEventListener("pointerleave", () => item.removeAttribute("data-highlighted"))
    item.addEventListener("click", (event) => {
      event.preventDefault()
      event.stopPropagation()
      const current = config()
      configStore.set({ data: serializeConfig(togglePin(current, project.key)) })
      pending = undefined
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    if (template && template.parentElement) template.before(item)
    else menu.append(item)
    pending = undefined
  }

  const observer = new MutationObserver(() => {
    if (!pending) return
    if (Date.now() - pending.at > 3000) {
      pending = undefined
      return
    }
    const menu = document.querySelector('[data-component="menu-v2-content"], [role="menu"]')
    if (menu) inject(menu)
  })
  observer.observe(document.body, { childList: true, subtree: true })
  document.addEventListener("contextmenu", onContextMenu, true)
  onCleanup(() => {
    observer.disconnect()
    document.removeEventListener("contextmenu", onContextMenu, true)
  })
}

function mountLeftSidebar(ctx, configStore) {
  const block = renderPanel(ctx, configStore, { compact: true, stockRows: true })
  block.setAttribute("data-opencode-projects", "left")

  let scheduled = false
  const ensure = () => {
    const recent = document.querySelector('[data-slot="sidebar-recent"] [data-scrollable]')
    const inbox = document.querySelector('[data-slot="sidebar-inbox-scroll"]')
    const mount = recent || inbox || document.querySelector('[data-slot="vertical-tabs-mount"]')
    if (!mount) return
    if (recent || inbox) {
      if (mount.firstElementChild !== block) mount.prepend(block)
      return
    }
    const anchor = Array.from(
      mount.querySelectorAll('[data-slot="sidebar-recent-groups"], [data-tab-group-header], [data-slot="sidebar-project-row"]'),
    ).find((node) => !node.closest("[data-opencode-projects]"))
    if (anchor) {
      if (!block.isConnected) anchor.before(block)
      else {
        const position = block.compareDocumentPosition(anchor)
        if (!(position & Node.DOCUMENT_POSITION_FOLLOWING)) anchor.before(block)
      }
    } else if (mount.firstElementChild !== block) {
      mount.prepend(block)
    }
  }
  const hideStale = () => {
    for (const node of document.querySelectorAll('[data-opencode-projects="left"]')) {
      if (node === block) continue
      if (node.style.display !== "none") node.style.display = "none"
    }
    // Older generations injected a New project row under Home; keep it out of view.
    for (const node of document.querySelectorAll('[data-opencode-projects="new-project"]')) {
      if (node.style.display !== "none") node.style.display = "none"
    }
    for (const node of document.querySelectorAll('[data-opencode-projects="groups-label"]')) {
      if (node === groupsLabel) continue
      node.style.display = "none"
    }
  }
  let groupsLabel
  const ensureGroupsLabel = () => {
    if (!parseConfig(configStore.value && configStore.value.data).left) {
      if (groupsLabel) groupsLabel.remove()
      return
    }
    const container = document.querySelector('[data-slot="sidebar-recent-groups"]')
    const firstGroup = Array.from(document.querySelectorAll('[data-tab-group-header]')).find((node) => !node.closest("[data-opencode-projects]"))
    const anchor = container || firstGroup
    if (!anchor) {
      if (groupsLabel) groupsLabel.remove()
      return
    }
    if (!groupsLabel) {
      groupsLabel = el("div", {
        "data-opencode-projects": "groups-label",
        class: "px-1.5 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-v2-text-text-faint",
      })
    }
    const label = ctx.t("groups.label")
    if (groupsLabel.textContent !== label) groupsLabel.textContent = label
    if (!groupsLabel.isConnected) {
      anchor.before(groupsLabel)
    } else {
      const position = groupsLabel.compareDocumentPosition(anchor)
      if (!(position & Node.DOCUMENT_POSITION_FOLLOWING)) anchor.before(groupsLabel)
    }
    if (block.isConnected && groupsLabel.isConnected && groupsLabel.parentElement === block.parentElement) {
      const relative = block.compareDocumentPosition(groupsLabel)
      if (!(relative & Node.DOCUMENT_POSITION_FOLLOWING)) block.after(groupsLabel)
    }
  }
  const observer = new MutationObserver(() => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      hideStale()
      ensure()
      ensureGroupsLabel()
    })
  })
  observer.observe(document.body, { childList: true, subtree: true })
  hideStale()
  ensure()
  ensureGroupsLabel()
  onCleanup(() => {
    observer.disconnect()
    block.remove()
    if (groupsLabel) groupsLabel.remove()
  })
}



module.exports = Plugin.define({
  i18n,
  stores: {
    config: {
      scope: "global",
      schema: Schema.Struct({ data: Schema.String }),
      initial: { data: "" },
    },
  },
  setup(ctx) {
    const configStore = ctx.stores.config

    ctx.add(Style, '[data-slot="vertical-tabs-footer"] { gap: 6px; }')

    ctx.add(Panel, () => ({
      id: "projects",
      region: "side",
      width: 300,
      list: () => [{ id: "projects", title: ctx.t("panel.title") }],
      render: () => renderPanel(ctx, configStore),
    }))

    ctx.add(SettingsPage, () => ({
      id: "opencode-projects",
      title: ctx.t("settings.page.title"),
      icon: "folder",
      entries: [
        { id: "left", title: ctx.t("settings.left.title"), description: ctx.t("settings.left.description") },
        { id: "recolor", title: ctx.t("settings.recolor.title"), description: ctx.t("settings.recolor.description") },
        { id: "archived", title: ctx.t("settings.archived.title"), description: ctx.t("settings.archived.description") },
        { id: "ide", title: ctx.t("settings.ide.title"), description: ctx.t("settings.ide.description") },
      ],
      render: () => renderSettings(ctx, configStore),
    }))

    ctx.add(Command, () => ({
      id: "projects",
      title: ctx.t("command.title"),
      description: ctx.t("command.description"),
      keywords: "projects проекты sessions сессии",
      slash: { name: "projects" },
      featured: false,
      run: () => openProjects(ctx),
    }))

    ctx.add(Command, () => ({
      id: "projects-settings",
      title: ctx.t("command.settings.title"),
      description: ctx.t("command.settings.description"),
      keywords: "projects настройки settings sidebar groups",
      slash: { name: "projects-settings" },
      run: () => ctx.layout.settings("opencode-projects"),
    }))

    ctx.add(MenuItem, () => ({
      menu: "session.panel",
      id: "projects",
      title: ctx.t("panel.title"),
      icon: "folder",
      run: () => openProjects(ctx),
    }))

    mountLeftSidebar(ctx, configStore)
    mountHomeProjectMenu(ctx, configStore)
  },
})

module.exports.default = module.exports
module.exports.__esModule = true
module.exports.__test = {
  normalizeConfig,
  parseConfig,
  serializeConfig,
  togglePin,
  createSection,
  renameSection,
  removeSection,
  moveProject,
  createSessionGroup,
  renameSessionGroup,
  removeSessionGroup,
  moveSession,
  toggleCollapsed,
  setShow,
  setIde,
  setLeft,
  setLeftCollapsed,
  groupProjects,
  groupSessions,
  basename,
  projectKey,
  sessionKey,
  renderPanel,
}
