const assert = require("node:assert")
const Module = require("node:module")

/* --- a tiny DOM ---------------------------------------------------------- */
class Node {
  constructor(tag) {
    this.tagName = tag
    this.children = []
    this.textContent = ""
    this.innerHTML = ""
    this.className = ""
    this.style = { cssText: "" }
    this.attrs = {}
    this.listeners = {}
    this.disabled = false
    this.classList = {
      add: (name) => {
        if (!this.className.split(/\s+/).includes(name)) this.className = `${this.className} ${name}`.trim()
      },
      remove: (name) => {
        this.className = this.className
          .split(/\s+/)
          .filter((item) => item && item !== name)
          .join(" ")
      },
    }
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node === undefined || node === null) continue
      this.children.push(node)
    }
  }
  replaceChildren(...nodes) {
    this.children = []
    this.append(...nodes)
  }
  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = []
    this.listeners[type].push(handler)
  }
  setAttribute(name, value) {
    this.attrs[name] = value
  }
  getBoundingClientRect() {
    return { left: 10, top: 10, right: 210, bottom: 40, width: 200, height: 30 }
  }
  remove() {}
}

const document = {
  createElement: (tag) => new Node(tag),
  body: new Node("body"),
  activeElement: null,
  addEventListener() {},
  removeEventListener() {},
}
global.document = document
global.window = { innerWidth: 1280, innerHeight: 800 }

function textOf(node) {
  if (!node || typeof node === "string") return String(node || "")
  return `${node.textContent || ""}${(node.children || []).map(textOf).join("")}`
}

function walk(node, visit) {
  visit(node)
  for (const child of node && node.children ? node.children : []) {
    if (child && child.children) walk(child, visit)
  }
}

function clickableContaining(root, text) {
  let found
  walk(root, (node) => {
    if (node.listeners && node.listeners.click && textOf(node).includes(text)) found = node
  })
  return found
}

function clickableByLabel(root, label) {
  let found
  walk(root, (node) => {
    if (node.listeners && node.listeners.click && node.attrs && node.attrs["aria-label"] === label) found = node
  })
  return found
}
function labeledProject(root, name, label) {
  let found
  walk(root, (node) => {
    if (!node.attrs || !Object.hasOwn(node.attrs, "data-tab-group-header") || !textOf(node).includes(name)) return
    walk(node, (child) => {
      if (child.attrs && child.attrs["aria-label"] === label) found = child
    })
  })
  return found
}

/* --- module shims -------------------------------------------------------- */
const gui = {
  Plugin: { define: (definition) => definition },
  Panel: { kind: "panel" },
  Command: { kind: "command" },
  MenuItem: { kind: "menu-item" },
  Style: { kind: "style" },
  TitlebarItem: { kind: "titlebar-item" },
}
const effect = { Schema: { String: { kind: "string" }, Struct: (fields) => ({ kind: "struct", fields }) } }

let currentEffect = undefined
function createEffect(run) {
  const wrapped = () => {
    const previous = currentEffect
    currentEffect = wrapped
    try {
      run()
    } finally {
      currentEffect = previous
    }
  }
  wrapped()
}
function createSignal(initial) {
  let value = initial
  const subscribers = new Set()
  return [
    () => {
      if (currentEffect) subscribers.add(currentEffect)
      return value
    },
    (next) => {
      value = typeof next === "function" ? next(value) : next
      for (const subscriber of [...subscribers]) subscriber()
    },
  ]
}
const solid = { createSignal, createEffect, onCleanup: () => {} }

const loads = Module._load
Module._load = function (request, parent, isMain) {
  if (request === "@opencode/plugin/gui") return gui
  if (request === "effect") return effect
  if (request === "solid-js") return solid
  return loads.call(this, request, parent, isMain)
}

const pluginBundle = require("../gui-experimental.cjs")
const plugin = pluginBundle.default || pluginBundle
const helpers = plugin.__test
const messages = plugin.i18n.ru
const t = (key, params) => {
  let text = messages[key]
  if (text === undefined) return key
  for (const [name, value] of Object.entries(params || {})) text = text.replaceAll(`{{${name}}}`, String(value))
  return text
}

/* --- fake app ------------------------------------------------------------ */
const opened = []
const registrations = []
const layoutCalls = []
let primaryProjects = [
  { id: "p1", canonical: "/tmp/alpha", name: "alpha", icon: { color: "#e33" } },
  { id: "p2", canonical: "/tmp/beta" },
]
let primaryFailure = false
let secondaryFailure = false
const server = {
  id: "sidecar",
  name: "Local",
  client: {
    project: {
      list: async () => {
        if (primaryFailure) throw new Error("primary unavailable")
        return primaryProjects
      },
    },
    session: {
      list: async () => ({
        data: [
          { id: "s1", title: "First task", time: { updated: Date.now() - 60_000 }, location: { directory: "/tmp/alpha" } },
          { id: "s2", title: "Second task", time: { updated: Date.now() - 3_600_000 }, location: { directory: "/tmp/alpha" } },
        ],
      }),
    },
  },
}
const secondary = {
  id: "remote",
  name: "Remote",
  client: {
    project: {
      list: async () => {
        if (secondaryFailure) throw new Error("remote unavailable")
        return [{ id: "p3", canonical: "/tmp/gamma", name: "gamma" }]
      },
    },
    session: { list: async () => ({ data: [] }) },
  },
}
let panelConfig = helpers.parseConfig("")
const sectionOne = helpers.createSection(panelConfig, "Section one")
panelConfig = helpers.createSection(sectionOne.config, "Section two").config
panelConfig = helpers.moveProject(panelConfig, "sidecar\u0000p1", sectionOne.section.id)
panelConfig = helpers.moveProject(panelConfig, "sidecar\u0000p2", sectionOne.section.id)
const config = { value: { data: helpers.serializeConfig(panelConfig) }, set(next) { this.value = next } }
const ctx = {
  id: "opencode-projects",
  t,
  locale: { locale: () => "ru-RU" },
  servers: { list: () => ["sidecar"], get: (id) => (id === "sidecar" ? server : undefined) },
  sessions: {
    current: () => ({ key: "sidecar\nses", id: "ses", server: { id: "sidecar" } }),
    list: () => [],
  },
  layout: { side: { opened: () => false, toggle: (...args) => layoutCalls.push(["toggle", ...args]) }, open: (...args) => layoutCalls.push(["open", ...args]) },
  tabs: { open: (input) => opened.push(input) },
  desktop: { reveal: async () => true, installed: async () => false, launch: async () => {} },
  dialogs: { prompt: async () => undefined, confirm: async () => false },
  toast: { show: () => {} },
  stores: { config },
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

;(async () => {
  plugin.setup({
    ...ctx,
    add: (kind, definition) => registrations.push({ kind, definition }),
  })
  const footerStyle = registrations.find((item) => item.kind === gui.Style)
  assert.ok(footerStyle, "Projects contributes footer spacing and hover styling")
  assert.match(footerStyle.definition, /\[data-slot="vertical-tabs-footer"\]\{gap:8px\}/)
  assert.match(footerStyle.definition, /aria-label="Проекты".*:hover,:focus-within\)\{width:1\.75rem!important\}/)
  const titlebar = registrations.find((item) => item.kind === gui.TitlebarItem)
  assert.ok(titlebar, "native Projects titlebar item should be registered")
  const titlebarItem = titlebar.definition()
  assert.strictEqual(titlebarItem.icon, "folder")
  assert.strictEqual(titlebarItem.label, "")
  assert.strictEqual(titlebarItem.title, "Проекты")
  assert.strictEqual(titlebarItem.ariaLabel, "Проекты")
  titlebarItem.run()
  assert.deepStrictEqual(layoutCalls.map(([name]) => name), ["toggle", "open"])
  assert.strictEqual(layoutCalls[1][1], "opencode-projects:projects")

  const root = helpers.renderPanel(ctx, config)
  if (!root || !root.children.length) throw new Error("panel rendered nothing")
  assert.ok(textOf(root).includes("Проекты"), "panel title is missing")
  let search
  walk(root, (node) => {
    if (node.tagName === "input") search = node
  })
  assert.strictEqual(search && search.attrs["aria-label"], "Поиск проектов", "search must have a localized accessible name")
  assert.match(search.className, /h-7.*border-v2-border-border-base.*focus-visible:outline/)
  let title
  walk(root, (node) => {
    if (node.textContent === "Проекты") title = node
  })
  assert.ok(title && title.className.includes("text-[12px] font-medium"), "panel title follows compact family typography")

  await sleep(50)
  const rendered = textOf(root)
  assert.ok(rendered.includes("alpha"), `project alpha is missing: ${rendered}`)
  assert.ok(rendered.includes("beta"), `project beta is missing: ${rendered}`)
  assert.ok(clickableByLabel(root, t("project.moveUp")), "projects expose a localized keyboard move-up control")
  assert.ok(clickableByLabel(root, t("project.moveDown")), "projects expose a localized keyboard move-down control")
  assert.ok(clickableByLabel(root, t("section.moveUp")), "sections expose a localized keyboard move-up control")
  assert.ok(clickableByLabel(root, t("section.moveDown")), "sections expose a localized keyboard move-down control")
  const projectDown = labeledProject(root, "alpha", t("project.moveDown"))
  assert.strictEqual(projectDown.attrs["aria-label"], "Переместить проект ниже", "keyboard controls have localized accessible names")
  for (const handler of projectDown.listeners.click) handler()
  assert.ok(helpers.parseConfig(config.value.data).projectOrder.includes("sidecar\u0000p1"), "keyboard project action persists ordering")
  const sectionUp = clickableByLabel(root, t("section.moveUp"))
  for (const handler of sectionUp.listeners.click) handler()
  assert.deepStrictEqual(helpers.parseConfig(config.value.data).sections.map((item) => item.name), ["Section two", "Section one"], "keyboard section action persists ordering")

  const alphaRow = clickableContaining(root, "alpha")
  if (!alphaRow) throw new Error("alpha row is not clickable")
  for (const handler of alphaRow.listeners.click) handler()

  await sleep(50)
  const expanded = textOf(root)
  assert.ok(expanded.includes("First task"), `session is missing: ${expanded}`)

  const sessionRow = clickableContaining(root, "First task")
  if (!sessionRow) throw new Error("session row is not clickable")
  for (const handler of sessionRow.listeners.click) handler()
  assert.strictEqual(opened.length, 1)
  assert.deepStrictEqual(opened[0], { server: "sidecar", id: "s1" }, "session should open")

  const refreshCtx = {
    ...ctx,
    servers: {
      list: () => ["sidecar", "remote"],
      get: (id) => ({ sidecar: server, remote: secondary })[id],
    },
  }
  const refreshRoot = helpers.renderPanel(refreshCtx, { value: { data: "" }, set() {} })
  await sleep(50)
  assert.ok(textOf(refreshRoot).includes("gamma"), "secondary server project should load")
  primaryProjects = [{ id: "p1", canonical: "/tmp/alpha", name: "alpha updated", icon: { color: "#e33" } }]
  secondaryFailure = true
  const refresh = clickableByLabel(refreshRoot, t("settings.refresh"))
  assert.ok(refresh, "refresh control should be available")
  for (const handler of refresh.listeners.click) handler()
  await sleep(50)
  assert.ok(textOf(refreshRoot).includes("alpha updated"), "successful server refresh should replace its project list")
  assert.ok(textOf(refreshRoot).includes("gamma"), "partial refresh must retain projects from a failed server")
  assert.ok(textOf(refreshRoot).includes(t("state.partial")), "partial refresh failure should remain visible")

  primaryFailure = true
  for (const handler of refresh.listeners.click) handler()
  await sleep(50)
  assert.ok(textOf(refreshRoot).includes("alpha updated"), "total refresh failure must retain prior projects")
  assert.ok(textOf(refreshRoot).includes("gamma"), "total refresh failure must retain every server's prior projects")
  primaryFailure = false
  secondaryFailure = false

  console.log("OK opencode-projects panel")
  process.exit(0)
})().catch((error) => {
  console.error("[FAIL]", error)
  process.exit(1)
})
