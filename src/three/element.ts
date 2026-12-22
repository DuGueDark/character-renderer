import type { CharacterClip, CharacterModelInput } from "../assets/character-models.js";
import type { CharacterClipOptions, CharacterMotion } from "../runtime/types.js";
import type { ThreeCharacterModelLoader } from "./three-adapter.js";
import type { GltfLoaderConstructor } from "./loaders.js";
import {
  mountCharacter,
  type CharacterMount,
  type MountCharacterOptions,
} from "./mount.js";

/** Everything the element needs to build its mount. */
export interface CharacterElementSetup {
  three: unknown;
  gltfLoader?: GltfLoaderConstructor;
  loadModel?: ThreeCharacterModelLoader;
  modelBaseUrl?: string;
  light?: "neutral" | "brand";
}

/** Public surface of the `<dzbot-character>` element. */
export interface CharacterElement extends HTMLElement {
  readonly mount: CharacterMount | null;
  readonly character: CharacterMount["character"] | null;
  play(clip: CharacterClip, options?: CharacterClipOptions): Promise<boolean>;
  setSkin(source: string | unknown): Promise<void>;
  setCape(source: string | unknown | null): Promise<void>;
  setModel(model: CharacterModelInput): Promise<boolean>;
  setMotion(motion: CharacterMotion | null): void;
}

const OBSERVED_ATTRIBUTES = [
  "model",
  "skin",
  "cape",
  "item",
  "clip",
  "motion",
  "paused",
] as const;

/**
 * Define the `<dzbot-character>` custom element.
 *
 * Attributes: `model` (classic/slim), `skin` (URL), `cape` (URL), `clip`
 * (idle/idle_sub_1/idle_sub_2/idle_sub_3/interact), `motion` (JSON
 * `CharacterMotion`), `paused`.
 *
 * Returns `null` outside a browser (no `HTMLElement`/`customElements`), so an
 * SSR import of the browser entry never crashes.
 */
export function defineCharacterElement(
  setup: CharacterElementSetup,
  tagName = "dzbot-character",
): CustomElementConstructor | null {
  if (typeof HTMLElement === "undefined" || typeof customElements === "undefined") {
    return null;
  }
  const existing = customElements.get(tagName);
  if (existing) return existing;

  class DzBotCharacterElement extends HTMLElement implements CharacterElement {
    static observedAttributes = OBSERVED_ATTRIBUTES;

    #mount: CharacterMount | null = null;
    #canvas: HTMLCanvasElement | null = null;

    get mount(): CharacterMount | null {
      return this.#mount;
    }

    get character(): CharacterMount["character"] | null {
      return this.#mount?.character ?? null;
    }

    connectedCallback(): void {
      if (this.#mount || !this.isConnected) return;
      const shadow = this.shadowRoot ?? this.attachShadow({ mode: "open" });
      if (!this.#canvas) {
        const style = this.ownerDocument.createElement("style");
        style.textContent =
          ":host{display:block;width:240px;height:320px;contain:content}" +
          "canvas{display:block;width:100%;height:100%}";
        const canvas = this.ownerDocument.createElement("canvas");
        shadow.append(style, canvas);
        this.#canvas = canvas;
      }

      const options: MountCharacterOptions = {
        ...setup,
        canvas: this.#canvas,
        model: (this.getAttribute("model") ?? undefined) as CharacterModelInput | undefined,
        skinUrl: this.getAttribute("skin") || null,
        capeUrl: this.getAttribute("cape") || null,
        heldItemUrl: this.getAttribute("item") || null,
        light:
          (this.getAttribute("light") as "neutral" | "brand" | null) ??
          setup.light,
        onReady: () => {
          this.dispatchEvent(
            new CustomEvent("character-ready", { bubbles: true, composed: true }),
          );
        },
        onError: (error) => this.#reportError(error),
      };

      try {
        this.#mount = mountCharacter(options);
      } catch (error) {
        this.#reportError(error);
        return;
      }

      const clip = this.getAttribute("clip");
      if (clip) void this.#mount.play(clip as CharacterClip).catch((error) => this.#reportError(error));
      const motion = this.getAttribute("motion");
      if (motion) this.#applyMotion(motion);
      if (this.hasAttribute("paused")) this.#mount.stop();
    }

    disconnectedCallback(): void {
      this.#mount?.dispose();
      this.#mount = null;
    }

    attributeChangedCallback(name: string, _oldValue: string | null, value: string | null): void {
      const mount = this.#mount;
      if (!mount) return;
      if (name === "skin") {
        if (value) void mount.setSkin(value).catch((error) => this.#reportError(error));
      } else if (name === "cape") {
        void mount.setCape(value || null).catch((error) => this.#reportError(error));
      } else if (name === "item") {
        void mount.setHeldItem(value || null).catch((error) => this.#reportError(error));
      } else if (name === "clip") {
        if (value) void mount.play(value as CharacterClip).catch((error) => this.#reportError(error));
      } else if (name === "model") {
        void mount
          .setModel((value ?? "classic") as CharacterModelInput)
          .catch((error) => this.#reportError(error));
      } else if (name === "motion") {
        this.#applyMotion(value);
      } else if (name === "paused") {
        if (value === null) mount.start();
        else mount.stop();
      }
    }

    play(clip: CharacterClip, options?: CharacterClipOptions): Promise<boolean> {
      return this.#mount?.play(clip, options) ?? Promise.resolve(false);
    }

    setSkin(source: string | unknown): Promise<void> {
      return this.#mount?.setSkin(source) ?? Promise.resolve();
    }

    setCape(source: string | unknown | null): Promise<void> {
      return this.#mount?.setCape(source) ?? Promise.resolve();
    }

    setModel(model: CharacterModelInput): Promise<boolean> {
      return this.#mount?.setModel(model) ?? Promise.resolve(false);
    }

    setMotion(motion: CharacterMotion | null): void {
      this.#mount?.setMotion(motion);
    }

    #applyMotion(value: string | null): void {
      if (!value) {
        this.#mount?.setMotion(null);
        return;
      }
      try {
        const parsed: unknown = JSON.parse(value);
        if (parsed !== null && typeof parsed !== "object") {
          throw new Error("motion precisa ser um objeto JSON");
        }
        this.#mount?.setMotion(parsed as CharacterMotion | null);
      } catch (error) {
        this.#reportError(error);
      }
    }

    #reportError(error: unknown): void {
      this.dispatchEvent(
        new CustomEvent("character-error", {
          detail: error,
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  customElements.define(tagName, DzBotCharacterElement);
  return DzBotCharacterElement;
}
