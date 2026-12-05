import type { SceneHandle } from "../../../core";

/** 21.1 stand-in for the Office scene; 21.2 replaces it with the pixel-art renderer. */
export function mountOfficePlaceholder(el: HTMLElement): SceneHandle {
  const box = el.createDiv({ cls: "kh-backdrop-placeholder", text: "Office" });
  return {
    dispose: () => box.remove(),
  };
}
