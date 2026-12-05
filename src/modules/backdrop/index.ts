import { Setting } from "obsidian";
import type { BackdropScene, HubModule, ModuleSettingsDef } from "../../core";
import { createBackdropRegistry } from "./registry";
import { mountOffice } from "./office/scene";
import { DEFAULT_BRIGHTNESS, officeBrightness } from "./office/brightness";

/**
 * `scene` is the selected backdrop (ADR-0015); `office.nameTags` shows session names over the characters;
 * `office.brightness` (0..100) is the evening light level in dark themes.
 */
export const backdropSettings: ModuleSettingsDef = {
  id: "backdrop",
  defaults: { scene: "brain", office: { nameTags: true, brightness: DEFAULT_BRIGHTNESS } },
};

interface BackdropData {
  scene?: unknown;
  office?: { nameTags?: unknown; brightness?: unknown };
}


export const backdropModule: HubModule = {
  id: "backdrop",
  load(hub, ctx) {
    const data = () => ctx.settings.get<BackdropData>();
    const scenes: BackdropScene[] = [
      {
        id: "brain",
        label: "Brain",
        available: () => hub.services.get("brainView") !== undefined,
        mount: (el) => hub.services.get("brainView")?.mount(el) ?? { dispose: () => undefined },
      },
      {
        id: "office",
        label: "Office",
        available: () => true,
        mount: (el) =>
          mountOffice(el, hub, {
            nameTags: () => data().office?.nameTags !== false,
            brightness: () => officeBrightness(data().office?.brightness),
          }),
      },
    ];
    const service = createBackdropRegistry({
      all: scenes,
      choice: () => {
        const scene = data().scene;
        return typeof scene === "string" ? scene : "brain";
      },
      store: async (id) => {
        await ctx.settings.update({ scene: id });
      },
    });
    hub.services.register("backdrop", service);
    ctx.register(() => hub.services.unregister("backdrop"));
    ctx.addCommand({ id: "backdrop-cycle", name: "Command center: cycle backdrop", callback: () => void service.cycle() });
    ctx.addSettingsSection({
      render(el) {
        new Setting(el)
          .setName("Command Center backdrop")
          .setDesc("Scene behind the Command Center cards. Takes effect without a reload.")
          .addDropdown((d) => {
            d.addOptions(Object.fromEntries(service.scenes().map((s) => [s.id, s.label])));
            d.setValue(service.selected()).onChange((v) => void service.select(v));
          });
        new Setting(el)
          .setName("Name tags")
          .setDesc("Office: show each character's session name.")
          .addToggle((t) =>
            t.setValue(data().office?.nameTags !== false).onChange(async (v) => {
              await ctx.settings.update({ office: { ...(data().office ?? {}), nameTags: v } });
              service.notify();
            }),
          );
        new Setting(el)
          .setName("Office brightness")
          .setDesc("Office: evening light level in dark themes (0 = dim, 100 = no tint).")
          .addSlider((s) =>
            s
              .setLimits(0, 100, 5)
              .setDynamicTooltip()
              .setValue(Math.round(officeBrightness(data().office?.brightness) * 100))
              .onChange(async (v) => {
                await ctx.settings.update({ office: { ...(data().office ?? {}), brightness: v } });
                service.notify();
              }),
          );
      },
    });
  },
};
