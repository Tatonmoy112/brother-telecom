/** Fixed application artwork; legacy workspace logos remain readable in storage. */
export const branding = {
  name: "Brothers Telecom",
  logo: { src: "/branding/logo.png", width: 900, height: 471 },
  mark: { src: "/branding/mark.png", width: 600, height: 399 },
  invoiceLogo: { width: 40, height: 22 }, // millimetres, shared by print and PDF
} as const;

export function containLogo(
  kind: "logo" | "mark",
  width: number,
  height: number,
) {
  const image = branding[kind];
  const scale = Math.min(width / image.width, height / image.height);
  return { width: image.width * scale, height: image.height * scale };
}
