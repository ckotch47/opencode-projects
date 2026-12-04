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

/* --- module shims -------------------------------------------------------- */
const gui = {
  Plugin: { define: (definition) => definition },
  Panel: { kind: "panel" },
  Command: { kind: "command" },
  MenuItem: { kind: "menu-item" },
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

const plugin = require("../gui-experimental.cjs")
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
const server = {
  id: "sidecar",
  name: "Local",
  client: {
    project: {
      list: async () => [
        { id: "p1", canonical: "/tmp/alpha", name: "alpha", icon: { color: "#e33" } },
        { id: "p2", canonical: "/tmp/beta" },
      ],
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
const config = { value: { data: "" }, set(next) { this.value = next } }
const ctx = {
  id: "opencode-projects",
  t,
  locale: { locale: () => "ru-RU" },
  servers: { list: () => ["sidecar"], get: (id) => (id === "sidecar" ? server : undefined) },
  sessions: {
    current: () => ({ key: "sidecar\nses", id: "ses", server: { id: "sidecar" } }),
    list: () => [],
  },
  layout: { side: { opened: () => true, toggle() {} }, open() {} },
  tabs: { open: (input) => opened.push(input) },
  desktop: { reveal: async () => true, installed: async () => false, launch: async () => {} },
  dialogs: { prompt: async () => undefined, confirm: async () => false },
  toast: { show: () => {} },
  stores: { config },
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

;(async () => {
  const root = helpers.renderPanel(ctx, config)
  if (!root || !root.children.length) throw new Error("panel rendered nothing")
  assert.ok(textOf(root).includes("Проекты"), "panel title is missing")

  await sleep(50)
  const rendered = textOf(root)
  assert.ok(rendered.includes("alpha"), `project alpha is missing: ${rendered}`)
  assert.ok(rendered.includes("beta"), `project beta is missing: ${rendered}`)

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


  // compact pinned block for the left sidebar
  const pinnedConfig = {
    value: { data: JSON.stringify({ pinned: ["sidecar\u0000p1"] }) },
    set(next) { this.value = next },
  }
  const compactRoot = helpers.renderPanel(ctx, pinnedConfig, { compact: true })
  assert.ok(textOf(compactRoot).includes("Закреплённые"), "compact title is missing")
  await sleep(50)
  assert.ok(textOf(compactRoot).includes("alpha"), `pinned project is missing: ${textOf(compactRoot)}`)
  assert.ok(!textOf(compactRoot).includes("beta"), "compact block must not list unpinned projects")

  const compactAlpha = clickableContaining(compactRoot, "alpha")
  if (!compactAlpha) throw new Error("compact alpha row is not clickable")
  for (const handler of compactAlpha.listeners.click) handler()
  await sleep(50)
  assert.ok(textOf(compactRoot).includes("First task"), `compact sessions did not expand: ${textOf(compactRoot)}`)

  console.log("OK opencode-projects panel")
  process.exit(0)
})().catch((error) => {
  console.error("[FAIL]", error)
  process.exit(1)
})
