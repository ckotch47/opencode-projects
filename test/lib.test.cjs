const assert = require("node:assert")
const Module = require("node:module")

const gui = {
  Plugin: { define: (definition) => definition },
  Panel: { kind: "panel" },
  Command: { kind: "command" },
  MenuItem: { kind: "menu-item" },
  TitlebarItem: { kind: "titlebar-item" },
}
const effect = {
  Schema: {
    String: { kind: "string" },
    Struct: (fields) => ({ kind: "struct", fields }),
  },
}
const solid = {
  createSignal: (value) => {
    let current = value
    return [() => current, (next) => (current = typeof next === "function" ? next(current) : next)]
  },
  createEffect: () => {},
  onCleanup: () => {},
}

const loads = Module._load
Module._load = function (request, parent, isMain) {
  if (request === "@opencode/plugin/gui") return gui
  if (request === "effect") return effect
  if (request === "solid-js") return solid
  return loads.call(this, request, parent, isMain)
}

const pluginBundle = require("../gui-experimental.cjs")
const plugin = pluginBundle.default || pluginBundle
const t = plugin.__test
if (!t) throw new Error("__test helpers are missing")
assert.strictEqual(plugin.default, plugin)
assert.strictEqual(plugin.__esModule, true)

/* defaults and parsing */
const empty = t.parseConfig("")
assert.deepStrictEqual(empty.pinned, [])
assert.deepStrictEqual(empty.sections, [])
assert.deepStrictEqual(empty.show, { pinned: true, recent: true, groups: true, empty: true, archived: false })
assert.deepStrictEqual(t.parseConfig("not json").pinned, [])

const roundtrip = t.parseConfig(t.serializeConfig({ ...empty, ide: "code" }))
assert.strictEqual(roundtrip.ide, "code")
const legacy = t.parseConfig(JSON.stringify({ left: false, leftCollapsed: true, recolor: false, pinned: [] }))
assert.strictEqual(legacy.left, undefined)
assert.strictEqual(legacy.leftCollapsed, undefined)
assert.strictEqual(legacy.recolor, undefined)
assert.deepStrictEqual(JSON.parse(t.serializeConfig(legacy)), {
  pinned: [],
  sections: [],
  projectSection: {},
  projectOrder: [],
  sessionGroups: {},
  sessionGroup: {},
  show: { pinned: true, recent: true, groups: true, empty: true, archived: false },
  collapsed: {},
  ide: "",
})

/* pinning */
let config = t.togglePin(empty, "server\u0000p1")
assert.deepStrictEqual(config.pinned, ["server\u0000p1"])
config = t.togglePin(config, "server\u0000p1")
assert.deepStrictEqual(config.pinned, [])

/* sections and project grouping */
let created = t.createSection(empty, "Work")
assert.ok(created.section && created.section.name === "Work")
config = created.config
const section = created.section
config = t.moveProject(config, "server\u0000p1", section.id)

const projects = [
  { key: "server\u0000p1", name: "alpha" },
  { key: "server\u0000p2", name: "beta" },
  { key: "server\u0000p3", name: "gamma" },
]
let grouped = t.groupProjects(projects, config)
assert.deepStrictEqual(grouped.pinned, [])
assert.deepStrictEqual(grouped.sections[0].projects.map((project) => project.name), ["alpha"])
assert.deepStrictEqual(grouped.unsorted.map((project) => project.name), ["beta", "gamma"])

/* Manual order persists across reloads and remains server-scoped. */
const secondSection = t.createSection(config, "Later").section
let orderedConfig = { ...config, sections: [...config.sections, secondSection] }
orderedConfig = t.reorderProject(orderedConfig, "server\u0000p3", "server\u0000p1", section.id)
grouped = t.groupProjects(projects, orderedConfig)
assert.deepStrictEqual(grouped.sections[0].projects.map((project) => project.key), ["server\u0000p3", "server\u0000p1"])
const persistedOrder = t.parseConfig(t.serializeConfig(orderedConfig))
assert.deepStrictEqual(t.groupProjects(projects, persistedOrder).sections[0].projects.map((project) => project.key), ["server\u0000p3", "server\u0000p1"])
orderedConfig = t.reorderProject(orderedConfig, "server\u0000p2", undefined, secondSection.id)
assert.strictEqual(t.groupProjects(projects, orderedConfig).sections[1].projects[0].key, "server\u0000p2", "empty section accepts a project drop")
orderedConfig = t.togglePin(orderedConfig, "server\u0000p3")
orderedConfig = t.reorderProject(orderedConfig, "server\u0000p3", "server\u0000p1", section.id)
assert.ok(!orderedConfig.pinned.includes("server\u0000p3"), "moving a pinned project into a section unpins it")
const multiServer = [{ key: "remote\u0000p3", name: "same project id" }, ...projects]
assert.ok(!t.groupProjects(multiServer, persistedOrder).sections[0].projects.some((project) => project.key === "remote\u0000p3"))
const reorderedSections = t.reorderSection(orderedConfig, secondSection.id, section.id)
assert.deepStrictEqual(reorderedSections.sections.map((item) => item.id), [secondSection.id, section.id])
assert.deepStrictEqual(t.reorderSection(orderedConfig, "missing", section.id), orderedConfig, "unknown section reorder is a no-op")

config = t.togglePin(config, "server\u0000p2")
grouped = t.groupProjects(projects, config)
assert.deepStrictEqual(grouped.pinned.map((project) => project.name), ["beta"])
assert.deepStrictEqual(grouped.unsorted.map((project) => project.name), ["gamma"])

/* hiding pinned puts the project back into its section/normal list */
const hiddenPinned = t.setShow(config, "pinned", false)
grouped = t.groupProjects(projects, hiddenPinned)
assert.deepStrictEqual(grouped.pinned, [])
assert.deepStrictEqual(grouped.unsorted.map((project) => project.name), ["beta", "gamma"])

/* empty sections can be hidden */
const emptySection = t.createSection(config, "Empty").config
assert.strictEqual(t.groupProjects(projects, emptySection).sections.length, 2)
assert.strictEqual(t.groupProjects(projects, t.setShow(emptySection, "empty", false)).sections.length, 1)

/* removeSection keeps projects and drops assignments */
const removed = t.removeSection(config, section.id)
assert.deepStrictEqual(removed.sections, [])
assert.strictEqual(removed.projectSection["server\u0000p1"], undefined)
assert.deepStrictEqual(t.groupProjects(projects, removed).pinned.map((project) => project.name), ["beta"])
assert.deepStrictEqual(t.groupProjects(projects, removed).unsorted.map((project) => project.name), ["alpha", "gamma"])

/* session groups */
let sessionConfig = t.createSection(empty, "Work").config
const groupResult = t.createSessionGroup(sessionConfig, "server\u0000p1", "Today")
sessionConfig = groupResult.config
const group = groupResult.group
assert.ok(group)

const sessions = [
  { key: "server\u0000s1", title: "one", time: { updated: 3 } },
  { key: "server\u0000s2", title: "two", time: { updated: 2 } },
  { key: "server\u0000s3", title: "three", time: { updated: 1 } },
]
sessionConfig = t.moveSession(sessionConfig, "server\u0000s2", group.id)
let sessionGroups = t.groupSessions(sessions, sessionConfig, "server\u0000p1")
assert.strictEqual(sessionGroups.length, 2)
assert.deepStrictEqual(sessionGroups[0].sessions.map((session) => session.key), ["server\u0000s1", "server\u0000s3"])
assert.deepStrictEqual(sessionGroups[1].sessions.map((session) => session.key), ["server\u0000s2"])

/* removing a group returns its sessions to Recent */
const withoutGroup = t.removeSessionGroup(sessionConfig, "server\u0000p1", group.id)
sessionGroups = t.groupSessions(sessions, withoutGroup, "server\u0000p1")
assert.strictEqual(sessionGroups.length, 1)
assert.deepStrictEqual(sessionGroups[0].sessions.map((session) => session.key), ["server\u0000s1", "server\u0000s2", "server\u0000s3"])

/* renaming */
assert.strictEqual(t.renameSection(config, section.id, "Office").sections[0].name, "Office")
assert.strictEqual(t.renameSessionGroup(sessionConfig, "server\u0000p1", group.id, "Later").sessionGroups["server\u0000p1"][0].name, "Later")

/* collapsed state */
const collapsed = t.toggleCollapsed(empty, "pinned")
assert.strictEqual(collapsed.collapsed.pinned, true)
assert.strictEqual(t.toggleCollapsed(collapsed, "pinned").collapsed.pinned, undefined)

/* basename works for both separators */
assert.strictEqual(t.basename("/home/user/alpha"), "alpha")
assert.strictEqual(t.basename("C:\\Users\\me\\beta\\"), "beta")

console.log("OK opencode-projects helpers")
