'use client';

import logo from '../assets/xinge-film-logo.png';

/*
 * The 心哥成片台 mark: a gold 心 inside a film frame with a play badge
 * (Logo B 心字胶片框), family-matched to 心哥导演台's 心字镜头.
 */
export function BrandLogo({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <img
      src={logo}
      width={size}
      height={size}
      alt="心哥成片台"
      aria-label="心哥成片台"
      className={`block shrink-0 ${className ?? ''}`.trim()}
      style={{ borderRadius: Math.round(size * 0.22) }}
      draggable={false}
    />
  );
}
