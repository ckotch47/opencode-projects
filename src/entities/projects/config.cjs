/* Project configuration normalization, serialization and pure grouping operations. */
let idCounter = 0

const DEFAULTS = {
  pinned: [],
  sections: [],
  projectSection: {},
  projectOrder: [],
  sessionGroups: {},
  sessionGroup: {},
  show: { pinned: true, recent: true, groups: true, empty: true, archived: false },
  collapsed: {},
  ide: "",
}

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
    projectOrder: Array.isArray(data.projectOrder) ? data.projectOrder.filter((item) => typeof item === "string") : [],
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
  return { ...config, projectSection, pinned: exists ? config.pinned.filter((item) => item !== key) : config.pinned }
}

function reorderProject(config, key, targetKey, sectionId) {
  const moved = moveProject(config, key, sectionId)
  const order = moved.projectOrder.filter((item) => item !== key)
  const targetIndex = targetKey ? order.indexOf(targetKey) : -1
  if (targetIndex < 0) order.push(key)
  else order.splice(targetIndex, 0, key)
  return { ...moved, pinned: moved.pinned.filter((item) => item !== key), projectOrder: order }
}

function reorderSection(config, sectionId, targetId) {
  if (sectionId === targetId) return config
  const sections = [...config.sections]
  const from = sections.findIndex((section) => section.id === sectionId)
  const to = sections.findIndex((section) => section.id === targetId)
  if (from < 0 || to < 0) return config
  const [section] = sections.splice(from, 1)
  sections.splice(to, 0, section)
  return { ...config, sections }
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
  const order = new Map(config.projectOrder.map((key, index) => [key, index]))
  const ordered = (items) => items.sort((left, right) =>
    (order.get(left.key) ?? Number.MAX_SAFE_INTEGER) - (order.get(right.key) ?? Number.MAX_SAFE_INTEGER)
    || left.name.localeCompare(right.name),
  )
  ordered(pinnedProjects)
  const sections = config.sections.map((section) => ({
    section,
    projects: ordered(rest.filter((project) => config.projectSection[project.key] === section.id)),
  }))
  const unsorted = ordered(rest.filter((project) => !known.has(config.projectSection[project.key])))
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


module.exports = {
  normalizeConfig, parseConfig, serializeConfig, togglePin, createSection, renameSection,
  removeSection, moveProject, createSessionGroup, renameSessionGroup, removeSessionGroup,
  reorderProject, reorderSection, moveSession, toggleCollapsed, setShow, setIde, groupProjects, groupSessions, basename,
  projectKey, sessionKey,
}
