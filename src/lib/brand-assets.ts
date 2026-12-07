import { branding } from "./branding";

const images: Partial<Record<"logo" | "mark", Promise<Uint8Array>>> = {};

/** Fetch bytes before handing bundled images to document parsers. Failed loads can retry. */
export function loadBrandImage(kind: "logo" | "mark") {
  return (images[kind] ??= fetch(branding[kind].src)
    .then(async (response) => {
      if (!response.ok)
        throw new Error("Official logo unavailable. Please retry.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (
        ![137, 80, 78, 71, 13, 10, 26, 10].every(
          (value, i) => bytes[i] === value,
        )
      )
        throw new Error("Official logo is invalid. Please retry.");
      return bytes;
    })
    .catch((error) => {
      delete images[kind];
      throw error;
    }));
}

export function imageDataUrl(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:image/png;base64,${btoa(binary)}`;
}
