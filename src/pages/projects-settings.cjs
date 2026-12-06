/* Projects settings page composition. */
const { createComponent } = require("solid-js")
const { parseConfig, serializeConfig, setIde, setShow } = require("../entities/projects/config.cjs")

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


module.exports = { renderSettings }
