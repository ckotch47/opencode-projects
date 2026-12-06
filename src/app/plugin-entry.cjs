/* Plugin entry: OpenCode registrations and route wiring. */
const { Command, MenuItem, Panel, Plugin, SettingsPage, Style, TitlebarItem } = require("@opencode/plugin/gui")
const { Schema } = require("effect")
const { renderPanel } = require("../pages/projects-panel.cjs")
const { renderSettings } = require("../pages/projects-settings.cjs")

const i18n = {
  en: {
    "panel.title": "Projects",
    "groups.label": "Groups",
    "command.title": "Open Projects",
    "settings.page.title": "Projects",
    "settings.page.description": "Configure archive visibility and IDE behavior.",
    "settings.section.sessions": "Sessions",
    "settings.archived.title": "Show archived sessions",
    "settings.archived.description": "Show archived sessions in the Projects panel.",
    "settings.ide.title": "IDE",
    "settings.ide.description": "App name or path used by Open in IDE.",
    "settings.open": "Settings…",
    "command.settings.title": "Projects settings",
    "command.settings.description": "Configure archive visibility and IDE behavior",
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
    "project.moveUp": "Move project up",
    "project.moveDown": "Move project down",
    "section.moveUp": "Move section up",
    "section.moveDown": "Move section down",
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
    "settings.page.description": "Настройки архива сессий и IDE.",
    "settings.section.sessions": "Сессии",
    "settings.archived.title": "Показывать архивные сессии",
    "settings.archived.description": "Показывать архивные сессии в панели Projects.",
    "settings.ide.title": "IDE",
    "settings.ide.description": "Имя приложения или путь для «Открыть в IDE».",
    "settings.open": "Настройки…",
    "command.settings.title": "Настройки проектов",
    "command.settings.description": "Настроить архив сессий и IDE",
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
    "project.moveUp": "Переместить проект выше",
    "project.moveDown": "Переместить проект ниже",
    "section.moveUp": "Переместить секцию выше",
    "section.moveDown": "Переместить секцию ниже",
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
    const projectTitle = ctx.t("panel.title").replace(/[\\"]/g, "\\$&")
    ctx.add(
      Style,
      `[data-slot="vertical-tabs-footer"]{gap:8px}` +
        `[data-slot="vertical-tabs-footer"]>[data-slot="titlebar-update"]:has(>button[aria-label="${projectTitle}"]):is(:hover,:focus-within){width:1.75rem!important}`,
    )

    ctx.add(Panel, () => ({
      id: "projects",
      region: "side",
      list: () => [{ id: "projects", title: ctx.t("panel.title") }],
      render: () => renderPanel(ctx, configStore),
    }))

    ctx.add(SettingsPage, () => ({
      id: "opencode-projects",
      title: ctx.t("settings.page.title"),
      icon: "folder",
      entries: [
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

    ctx.add(TitlebarItem, () => ({
      id: "projects",
      label: "",
      title: ctx.t("panel.title"),
      ariaLabel: ctx.t("panel.title"),
      icon: "folder",
      run: () => openProjects(ctx),
    }))
  },
})


module.exports.default = module.exports
module.exports.__esModule = true
module.exports.__test = {
  ...require("../entities/projects/config.cjs"),
  renderPanel,
}
