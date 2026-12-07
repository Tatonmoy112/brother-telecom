import Image from "next/image";
import { branding } from "@/lib/branding";

export function BrandLogo({
  symbol = false,
  decorative = false,
  className = "",
}: {
  symbol?: boolean;
  decorative?: boolean;
  className?: string;
}) {
  const asset = symbol ? branding.mark : branding.logo;
  return (
    <Image
      src={asset.src}
      width={asset.width}
      height={asset.height}
      alt={decorative ? "" : `${branding.name} logo`}
      loading="eager"
      unoptimized
      className={`official-logo ${symbol ? "official-mark" : "official-lockup"} ${className}`}
    />
  );
}
