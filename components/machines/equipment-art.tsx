'use client';

import type { StationId, Variant } from '@/lib/machines';

export type EquipmentArtId =
  | `${StationId}-${Variant}`
  | `cardio-${'walk' | 'treadmill' | 'bike' | 'elliptical'}`
  | 'detail-pin-stack'
  | 'editorial-gym';

interface Props {
  id: EquipmentArtId;
  className?: string;
  fallback?: string;
}

// Public category artwork only. It does not select an equipment ID, supply
// setup or a load. Adjacent localized text is the accessible name.
export function EquipmentArt({ id, className, fallback }: Props) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- local versioned static asset, no remote optimizer
    <img
      key={id}
      src={`/repnotch/machines/phase7/${id}.webp`}
      alt=""
      width={440}
      height={440}
      decoding="async"
      className={className}
      onError={(event) => {
        const img = event.currentTarget;
        if (fallback && img.dataset.fallbackUsed !== 'true') {
          img.dataset.fallbackUsed = 'true';
          img.src = fallback;
        } else {
          // Adjacent text remains usable even in an offline/cache miss.
          img.style.visibility = 'hidden';
        }
      }}
    />
  );
}
