import React, { useState } from 'react';
import { DrinkArt, DrinkArtProps } from './DrinkArt';

export interface PhotoSlotProps extends DrinkArtProps {
  photoUrl?: string;
  alt?: string;
  duotone?: boolean;
}

/**
 * First-class studio photography slot (`docs/PHOTO-SPEC.md`).
 * - Accepts a real transparent PNG or WebP (1200x1500, 4:5 front-three-quarter angle)
 * - Applies the same category-tinted soft backdrop shape and elliptical contact shadow automatically
 * - Lazy-loads with a soft blurred placeholder and falls back seamlessly to layered studio SVG `DrinkArt`
 */
export const PhotoSlot: React.FC<PhotoSlotProps> = ({
  photoUrl,
  alt,
  duotone = false,
  showBackdrop = true,
  ...artProps
}) => {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  const isBotanicalOrCold =
    artProps.artKey === 'matcha-latte' ||
    artProps.artKey === 'tea-cup' ||
    artProps.artKey === 'iced-latte' ||
    artProps.artKey === 'cold-brew' ||
    artProps.artKey === 'sparkling-water';

  if (photoUrl && !imageFailed) {
    return (
      <div
        className={`relative inline-flex items-center justify-center select-none ${
          artProps.className || 'w-24 h-24'
        }`}
      >
        {/* Shared soft studio backdrop */}
        {showBackdrop && (
          <div
            className="absolute inset-2 rounded-[28px] opacity-90"
            style={{
              backgroundColor: isBotanicalOrCold
                ? 'var(--brand-soft)'
                : 'var(--surface-2)',
            }}
          />
        )}

        {/* Blurred warm placeholder while lazy loading */}
        {!imageLoaded && (
          <div
            aria-hidden="true"
            className="absolute inset-3 rounded-[22px] bg-[var(--surface-2)] blur-sm alba-skeleton"
          />
        )}

        {/* Shared elliptical contact shadow */}
        <div
          aria-hidden="true"
          className="absolute bottom-2 left-1/2 -translate-x-1/2 w-3/5 h-2.5 rounded-full blur-[2px]"
          style={{ backgroundColor: 'var(--art-shadow)' }}
        />

        <img
          src={photoUrl}
          alt={alt || artProps.artKey.replace(/-/g, ' ')}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setImageLoaded(true)}
          onError={() => setImageFailed(true)}
          className={`relative z-10 w-full h-full object-contain transition-opacity duration-300 ${
            imageLoaded ? 'opacity-100' : 'opacity-0'
          } ${duotone ? 'contrast-105' : ''}`}
        />
      </div>
    );
  }

  return <DrinkArt showBackdrop={showBackdrop} {...artProps} />;
};
