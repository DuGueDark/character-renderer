export type CharacterModelVariant = "classic" | "slim";
export type CharacterModelInput = CharacterModelVariant | "default";

export const CHARACTER_CLIPS = [
  "idle",
  "idle_sub_1",
  "idle_sub_2",
  "idle_sub_3",
  "interact",
] as const;

export type CharacterClip = (typeof CHARACTER_CLIPS)[number];

export interface CharacterModelAsset {
  variant: CharacterModelVariant;
  fileName: "classic-player.glb" | "slim-player.glb";
  /** Path inside the installed package; each app decides how it serves assets. */
  packagePath: `assets/${CharacterModelAsset["fileName"]}`;
}

const MODEL_ASSETS: Record<CharacterModelVariant, CharacterModelAsset> = {
  classic: {
    variant: "classic",
    fileName: "classic-player.glb",
    packagePath: "assets/classic-player.glb",
  },
  slim: {
    variant: "slim",
    fileName: "slim-player.glb",
    packagePath: "assets/slim-player.glb",
  },
};

export function normalizeModelVariant(
  model: CharacterModelInput,
): CharacterModelVariant {
  return model === "slim" ? "slim" : "classic";
}

export function getCharacterModelAsset(
  model: CharacterModelInput,
): CharacterModelAsset {
  return MODEL_ASSETS[normalizeModelVariant(model)];
}

/**
 * Resolve an asset URL without assuming Next.js, a public folder, or a bundler.
 *
 * `baseUrl` should point to a directory containing the two GLB files. The
 * package intentionally does not fetch or rewrite application URLs itself.
 */
export function resolveCharacterModelUrl(
  baseUrl: string,
  model: CharacterModelInput,
): string {
  const base = baseUrl.trim();
  if (!base) throw new Error("A base URL dos modelos é obrigatória");
  const asset = getCharacterModelAsset(model);
  return `${base.replace(/\/+$/, "")}/${asset.fileName}`;
}

export interface SafeGlbDocument {
  images?: unknown[];
  textures?: unknown[];
  buffers?: Array<{ uri?: string }>;
  nodes?: Array<{ name?: string }>;
  animations?: Array<{ name?: string; channels?: unknown[] }>;
}

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
/** Teto de tamanho do modelo: um GLB de personagem tem ~100 KB. */
export const MAX_CHARACTER_MODEL_BYTES = 8 * 1024 * 1024;

/** Parse and reject GLB resources that could trigger secondary network loads. */
export function readSafeGlbDocument(bytes: ArrayBuffer): SafeGlbDocument {
  if (bytes.byteLength < 20) throw new Error("GLB do personagem incompleto");

  const header = new DataView(bytes);
  if (header.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error("Cabeçalho GLB inválido");
  }
  if (header.getUint32(4, true) !== 2) {
    throw new Error("O modelo do personagem precisa ser glTF 2");
  }
  if (header.getUint32(8, true) !== bytes.byteLength) {
    throw new Error("Tamanho declarado do GLB não confere");
  }

  const jsonLength = header.getUint32(12, true);
  const jsonType = header.getUint32(16, true);
  const jsonEnd = 20 + jsonLength;
  if (jsonType !== JSON_CHUNK || jsonEnd > bytes.byteLength) {
    throw new Error("Chunk JSON do GLB inválido");
  }

  const jsonText = new TextDecoder()
    .decode(new Uint8Array(bytes, 20, jsonLength))
    .replace(/[\u0000 ]+$/g, "");
  const document = JSON.parse(jsonText) as SafeGlbDocument;

  if ((document.images?.length ?? 0) > 0 || (document.textures?.length ?? 0) > 0) {
    throw new Error("O modelo não pode carregar imagens nem texturas embutidas");
  }
  if (
    document.buffers?.some(
      (buffer) => buffer && typeof buffer.uri === "string",
    )
  ) {
    throw new Error("O modelo não pode carregar buffers externos");
  }

  return document;
}

export async function fetchSafeCharacterModel<TModel>(
  url: string,
  parse: (bytes: ArrayBuffer, signal: AbortSignal) => Promise<TModel>,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
  maxBytes = MAX_CHARACTER_MODEL_BYTES,
): Promise<TModel> {
  assertSameOriginAssetUrl(url);
  const response = await fetcher(url, {
    signal,
    credentials: "same-origin",
  });
  if (!response.ok) {
    throw new Error(`Falha ao carregar modelo do personagem (${response.status})`);
  }

  const declared = Number(response.headers?.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error("O modelo do personagem é grande demais");
  }

  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > maxBytes) {
    throw new Error("O modelo do personagem é grande demais");
  }
  readSafeGlbDocument(bytes);
  if (signal?.aborted) throw new DOMException("Carregamento cancelado", "AbortError");
  return parse(bytes, signal ?? new AbortController().signal);
}

function assertSameOriginAssetUrl(input: string): void {
  const value = input.trim();
  if (!value || value.startsWith("//") || value.startsWith("\\\\")) {
    throw new Error("O modelo precisa usar um caminho local da aplicação");
  }

  const isRelativePath =
    value.startsWith("/") ||
    (!/^[a-z][a-z\d+.-]*:/i.test(value) && !value.startsWith("\\"));
  if (isRelativePath) return;

  const currentOrigin =
    typeof globalThis.location !== "undefined"
      ? globalThis.location.origin
      : null;
  if (!currentOrigin) {
    throw new Error("URL absoluta do modelo não permitida fora do navegador");
  }

  let resolved: URL;
  try {
    resolved = new URL(value, currentOrigin);
  } catch {
    throw new Error("URL do modelo inválida");
  }
  if (
    resolved.origin !== currentOrigin ||
    (resolved.protocol !== "https:" && resolved.protocol !== "http:")
  ) {
    throw new Error("O modelo deve ser servido pela mesma origem da aplicação");
  }
}
