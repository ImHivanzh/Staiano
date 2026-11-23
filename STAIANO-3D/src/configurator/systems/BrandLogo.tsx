import Image from "next/image";
import styles from "./BrandLogo.module.css";

/** Loghi ufficiali già nel progetto; le marche senza file restano in testo. */
const BRAND_LOGOS: Record<string, string> = {
  daikin: "/catalog-assets/brands/daikin.png",
  gree: "/catalog-assets/brands/gree.png",
  chaffoteaux: "/catalog-assets/brands/chaffoteaux.jpg",
  lg: "/catalog-assets/brands/lg.svg",
  "mitsubishi electric": "/catalog-assets/brands/mitsubishi-electric.svg",
  innova: "/catalog-assets/brands/innova.svg",
  "olimpia splendid": "/catalog-assets/brands/olimpia-splendid.png",
  aermec: "/catalog-assets/brands/aermec.svg",
  cordivari: "/catalog-assets/brands/cordivari.svg",
  zehnder: "/catalog-assets/brands/zehnder.svg",
  lazzarini: "/catalog-assets/brands/lazzarini.png",
  global: "/catalog-assets/brands/global.png",
};

export function brandLogoSrc(brand: string): string | undefined {
  return BRAND_LOGOS[brand.trim().toLowerCase()];
}

/** Marchio come logo (nome accessibile = marca); senza logo mostra il nome. */
export function BrandLogo({ brand }: { brand: string }) {
  const src = brandLogoSrc(brand);
  return src ? (
    <Image
      unoptimized
      className={styles.logo}
      src={src}
      alt={brand}
      width={160}
      height={64}
    />
  ) : (
    <strong>{brand}</strong>
  );
}
