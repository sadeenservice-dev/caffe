import React, { useId } from 'react';
import { DrinkArtKey, DrinkSizeName } from '../domain/types';

export type MilkTone = 'Whole' | 'Skim' | 'Oat' | 'Almond' | 'None';

export const DRINK_ART_KEYS: DrinkArtKey[] = [
  'espresso',
  'double-espresso',
  'americano',
  'cappuccino',
  'latte',
  'flat-white',
  'mocha',
  'cortado',
  'iced-latte',
  'cold-brew',
  'iced-americano',
  'matcha-latte',
  'hot-chocolate',
  'chai-latte',
  'orange-juice',
  'sparkling-water',
  'tea-cup',
  'croissant',
  'almond-croissant',
  'banana-bread',
  'toastie',
];

export interface DrinkArtProps {
  artKey: DrinkArtKey;
  size?: DrinkSizeName | number;
  milk?: MilkTone;
  temperature?: 'Hot' | 'Iced';
  showBackdrop?: boolean;
  className?: string;
}

const MILK_TONE_HEX: Record<MilkTone, { top: string; bottom: string }> = {
  Whole: { top: '#FBF7F0', bottom: '#EBE1D3' },
  Skim: { top: '#F4F7F8', bottom: '#DFE7EA' },
  Oat: { top: '#EFE3CF', bottom: '#DBC8AC' },
  Almond: { top: '#F1DFCE', bottom: '#DEC4AD' },
  None: { top: '#FBF7F0', bottom: '#EBE1D3' },
};

/**
 * High-fidelity studio layered SVG product photography replacement.
 * - Single top-left soft key light across every item
 * - Category-tinted arch/organic blob backdrop (--surface-2 or --brand-soft)
 * - Soft elliptical contact shadow + surface reflection
 * - Translucent glass gradients with refraction ice cubes & condensation droplets
 * - Matte glazed ceramic gradient with rim highlight & feTurbulence microfoam/crema
 * - Size scales vessel height; milk choice shifts liquid gradient; temperature toggles steam vs ice
 */
export const DrinkArt: React.FC<DrinkArtProps> = ({
  artKey,
  size = 'Medium',
  milk = 'Whole',
  temperature,
  showBackdrop = true,
  className,
}) => {
  const uid = useId().replace(/:/g, '');
  const numericPx = typeof size === 'number' ? size : undefined;
  const resolvedClassName =
    className ||
    (numericPx
      ? numericPx <= 28
        ? 'w-7 h-7 shrink-0'
        : numericPx <= 44
        ? 'w-11 h-11 shrink-0'
        : 'w-16 h-16 shrink-0'
      : 'w-24 h-24');

  const sizeScale =
    size === 'Small' ? 0.86 : size === 'Large' ? 1.12 : 1.0;

  const milkColors = MILK_TONE_HEX[milk] || MILK_TONE_HEX.Whole;

  const defaultIced =
    artKey === 'iced-latte' ||
    artKey === 'cold-brew' ||
    artKey === 'iced-americano' ||
    artKey === 'orange-juice' ||
    artKey === 'sparkling-water';

  const isIced =
    temperature !== undefined ? temperature === 'Iced' : defaultIced;

  const isFood =
    artKey === 'croissant' ||
    artKey === 'almond-croissant' ||
    artKey === 'banana-bread' ||
    artKey === 'toastie';

  const isBotanicalOrCold =
    artKey === 'matcha-latte' ||
    artKey === 'tea-cup' ||
    artKey === 'iced-latte' ||
    artKey === 'cold-brew' ||
    artKey === 'sparkling-water';

  const backdropFill = isBotanicalOrCold
    ? 'var(--brand-soft)'
    : 'var(--surface-2)';

  // Studio Bakery & Kitchen items
  if (isFood) {
    return (
      <svg
        viewBox="0 0 140 140"
        className={resolvedClassName}
        role="img"
        aria-label={`${artKey.replace(/-/g, ' ')} studio illustration`}
      >
        <defs>
          <linearGradient id={`plate-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--art-ceramic-top)" />
            <stop offset="100%" stopColor="var(--art-ceramic-bottom)" />
          </linearGradient>
          <linearGradient id={`pastry-${uid}`} x1="15%" y1="5%" x2="85%" y2="95%">
            <stop offset="0%" stopColor="#F2C078" />
            <stop offset="48%" stopColor="#D89444" />
            <stop offset="100%" stopColor="#9C5B1D" />
          </linearGradient>
          <linearGradient id={`glaze-${uid}`} x1="0%" y1="0%" x2="70%" y2="80%">
            <stop offset="0%" stopColor="#FFFDF8" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#FFFDF8" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`crumb-${uid}`} x1="10%" y1="0%" x2="90%" y2="100%">
            <stop offset="0%" stopColor="#C88B4E" />
            <stop offset="55%" stopColor="#9E622B" />
            <stop offset="100%" stopColor="#6E3F16" />
          </linearGradient>
          <linearGradient id={`cheese-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FCE08B" />
            <stop offset="60%" stopColor="#E9A836" />
            <stop offset="100%" stopColor="#C77D1A" />
          </linearGradient>
          <filter id={`tex-${uid}`} x="0%" y="0%" width="100%" height="100%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.65"
              numOctaves="2"
              result="noise"
            />
            <feColorMatrix
              type="matrix"
              values="0 0 0 0 0.35  0 0 0 0 0.20  0 0 0 0 0.08  0 0 0 0.14 0"
            />
            <feComposite in2="SourceGraphic" operator="in" />
          </filter>
        </defs>

        {/* Soft organic arch/blob backdrop */}
        {showBackdrop && (
          <path
            d="M24 106 C20 62, 34 24, 70 24 C106 24, 120 62, 116 106 C113 118, 27 118, 24 106 Z"
            fill={backdropFill}
            opacity="0.88"
          />
        )}

        {/* Elliptical contact shadow + subtle table reflection */}
        <ellipse cx="72" cy="112" rx="48" ry="9.5" fill="var(--art-shadow)" />
        <ellipse cx="64" cy="115" rx="34" ry="4" fill="var(--art-reflection)" opacity="0.45" />

        {/* Matte stoneware plate */}
        <ellipse
          cx="70"
          cy="104"
          rx="47"
          ry="11"
          fill={`url(#plate-${uid})`}
        />
        <ellipse
          cx="68"
          cy="103"
          rx="41"
          ry="8"
          fill="none"
          stroke="var(--art-ceramic-rim)"
          strokeWidth="1.2"
          opacity="0.8"
        />

        {artKey === 'croissant' || artKey === 'almond-croissant' ? (
          <g>
            {/* Back crescent tips */}
            <path
              d="M26 94 C20 74, 34 54, 48 56 C42 68, 38 84, 34 96 C30 98, 27 97, 26 94 Z"
              fill={`url(#pastry-${uid})`}
            />
            <path
              d="M114 94 C120 74, 106 54, 92 56 C98 68, 102 84, 106 96 C110 98, 113 97, 114 94 Z"
              fill={`url(#pastry-${uid})`}
            />
            {/* Layered flaky middle ribs */}
            <path
              d="M34 88 C30 64, 48 46, 70 46 C92 46, 110 64, 106 88 C98 96, 84 86, 70 86 C56 86, 42 96, 34 88 Z"
              fill={`url(#pastry-${uid})`}
            />
            {/* Top golden laminated saddle */}
            <path
              d="M45 81 C43 60, 56 44, 70 44 C84 44, 97 60, 95 81 C87 87, 53 87, 45 81 Z"
              fill={`url(#pastry-${uid})`}
            />
            {/* Flaky lamination lines */}
            <path
              d="M47 72 C55 57, 85 57, 93 72"
              fill="none"
              stroke="#7A4312"
              strokeWidth="1.4"
              opacity="0.55"
            />
            <path
              d="M52 64 C60 52, 80 52, 88 64"
              fill="none"
              stroke="#7A4312"
              strokeWidth="1.3"
              opacity="0.5"
            />
            {/* Top-left key light glaze highlight */}
            <path
              d="M49 66 C53 51, 68 46, 77 52 C68 54, 57 59, 49 66 Z"
              fill={`url(#glaze-${uid})`}
            />
            {/* Crumb texture overlay */}
            <ellipse
              cx="70"
              cy="68"
              rx="32"
              ry="18"
              filter={`url(#tex-${uid})`}
            />
            {artKey === 'almond-croissant' && (
              <g>
                {/* Frangipane & toasted flaked almonds + powdered sugar dusting */}
                <ellipse cx="58" cy="57" rx="5.5" ry="2.6" fill="#F5E6CC" stroke="#B58347" strokeWidth="0.8" transform="rotate(-14 58 57)" />
                <ellipse cx="69" cy="54" rx="5.8" ry="2.7" fill="#FAF0DF" stroke="#B58347" strokeWidth="0.8" transform="rotate(6 69 54)" />
                <ellipse cx="80" cy="58" rx="5.2" ry="2.5" fill="#F2DFC1" stroke="#B58347" strokeWidth="0.8" transform="rotate(20 80 58)" />
                <ellipse cx="64" cy="63" rx="4.8" ry="2.3" fill="#F7EAD4" stroke="#B58347" strokeWidth="0.8" transform="rotate(-6 64 63)" />
                <ellipse cx="75" cy="65" rx="4.6" ry="2.2" fill="#F5E6CC" stroke="#B58347" strokeWidth="0.8" transform="rotate(12 75 65)" />
              </g>
            )}
          </g>
        ) : artKey === 'banana-bread' ? (
          <g>
            {/* 3D Perspective Banana Bread Loaf Slice */}
            <path
              d="M36 62 L46 50 C58 43, 84 43, 96 50 L102 58 L102 94 L36 96 Z"
              fill="#6E3D15"
            />
            <rect
              x="36"
              y="56"
              width="62"
              height="41"
              rx="7"
              fill={`url(#crumb-${uid})`}
            />
            {/* Caramelized top crust crown */}
            <path
              d="M35 60 C46 47, 86 47, 99 60 C95 65, 39 65, 35 60 Z"
              fill="#592F0E"
            />
            {/* Key-light highlight on crust */}
            <path
              d="M40 57 C52 49, 74 49, 86 55"
              fill="none"
              stroke="#E6B27A"
              strokeWidth="1.8"
              strokeLinecap="round"
              opacity="0.65"
            />
            {/* Walnut pieces & banana crumb flecks */}
            <ellipse cx="52" cy="73" rx="4.2" ry="2.8" fill="#522B0D" />
            <ellipse cx="52" cy="72.5" rx="2.5" ry="1.4" fill="#D9B384" />
            <ellipse cx="73" cy="69" rx="4.8" ry="3" fill="#522B0D" />
            <ellipse cx="73" cy="68.5" rx="2.8" ry="1.5" fill="#D9B384" />
            <ellipse cx="83" cy="83" rx="3.8" ry="2.4" fill="#522B0D" />
            <ellipse cx="61" cy="85" rx="3.5" ry="2.2" fill="#522B0D" />
            <rect
              x="36"
              y="56"
              width="62"
              height="41"
              rx="7"
              filter={`url(#tex-${uid})`}
            />
          </g>
        ) : (
          <g>
            {/* Artisanal Sourdough Cheese Toastie Cross-Section */}
            {/* Back half slice */}
            <path
              d="M36 74 L68 48 L106 68 L74 92 Z"
              fill="#C6863E"
            />
            {/* Melted golden cheddar & gruyère ooze */}
            <path
              d="M34 78 Q52 93 74 95 Q92 86 105 74 L105 81 Q90 94 74 100 Q50 98 34 84 Z"
              fill={`url(#cheese-${uid})`}
            />
            {/* Top sourdough slice with golden butter sear */}
            <path
              d="M32 75 L66 47 C74 45, 96 55, 105 68 L72 91 C56 89, 40 82, 32 75 Z"
              fill={`url(#pastry-${uid})`}
            />
            {/* Panini grill char lines */}
            <line x1="52" y1="64" x2="72" y2="57" stroke="#6E3B10" strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
            <line x1="60" y1="73" x2="82" y2="65" stroke="#6E3B10" strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
            <line x1="68" y1="81" x2="90" y2="73" stroke="#6E3B10" strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
            {/* Top-left key light sheen */}
            <path
              d="M40 72 L66 51 L80 57 L52 77 Z"
              fill={`url(#glaze-${uid})`}
            />
          </g>
        )}
      </svg>
    );
  }

  // Drink vessel geometry
  const isShortCup =
    artKey === 'espresso' ||
    artKey === 'double-espresso' ||
    artKey === 'cortado';
  const isTea = artKey === 'tea-cup';

  const baseTopY = isShortCup
    ? 56
    : Math.round(36 - (sizeScale - 1) * 20);
  const baseBottomY = 106;
  const cupHeight = baseBottomY - baseTopY;
  const cupLeftX = isShortCup ? 41 : 37;
  const cupRightX = isShortCup ? 99 : 103;
  const cupWidth = cupRightX - cupLeftX;

  // Liquid palette for realistic studio layering
  let topLayerColor = '#3A2214';
  let midLayerColor = milkColors.top;
  let bottomLayerColor = milkColors.bottom;
  let cremaColor = '#D2955E';
  let isClearLiquid = false;

  if (artKey === 'espresso' || artKey === 'double-espresso') {
    topLayerColor = '#D6985E';
    midLayerColor = '#4B2814';
    bottomLayerColor = '#211007';
    cremaColor = '#E5B382';
  } else if (
    artKey === 'americano' ||
    artKey === 'iced-americano' ||
    artKey === 'cold-brew'
  ) {
    topLayerColor = '#4E2A16';
    midLayerColor = '#331A0C';
    bottomLayerColor = '#1E0E06';
    cremaColor = '#B87B48';
  } else if (artKey === 'matcha-latte') {
    topLayerColor = '#5E8E54';
    midLayerColor = isIced ? '#78A66E' : milkColors.top;
    bottomLayerColor = milkColors.bottom;
    cremaColor = '#8AB57E';
  } else if (artKey === 'chai-latte') {
    topLayerColor = '#C28858';
    midLayerColor = milkColors.top;
    bottomLayerColor = '#D4AC84';
    cremaColor = '#E6C6A5';
  } else if (artKey === 'hot-chocolate' || artKey === 'mocha') {
    topLayerColor = '#613B26';
    midLayerColor = '#7D5138';
    bottomLayerColor = milkColors.bottom;
    cremaColor = '#B5896D';
  } else if (artKey === 'orange-juice') {
    topLayerColor = '#F7B038';
    midLayerColor = '#EA8E22';
    bottomLayerColor = '#D46E12';
    cremaColor = '#FCD278';
  } else if (artKey === 'sparkling-water') {
    topLayerColor = '#E5F2F0';
    midLayerColor = '#CBE3E0';
    bottomLayerColor = '#B0D1CD';
    cremaColor = '#F4FAF9';
    isClearLiquid = true;
  } else if (artKey === 'tea-cup') {
    topLayerColor = '#B87338';
    midLayerColor = '#9E5B24';
    bottomLayerColor = '#7D4315';
    cremaColor = '#D69B65';
  } else {
    // Latte, Cappuccino, Flat White, Cortado, Iced Latte
    topLayerColor = '#4A2B18';
    midLayerColor = milkColors.top;
    bottomLayerColor = milkColors.bottom;
    cremaColor = '#D49A64';
  }

  // Tapered vessel path (wider at top rim, gently curved base)
  const bottomInset = isIced ? 4 : 7;
  const vesselPath = `
    M ${cupLeftX} ${baseTopY}
    L ${cupRightX} ${baseTopY}
    L ${cupRightX - bottomInset} ${baseBottomY - 8}
    Q ${cupRightX - bottomInset} ${baseBottomY} ${cupRightX - bottomInset - 8} ${baseBottomY}
    L ${cupLeftX + bottomInset + 8} ${baseBottomY}
    Q ${cupLeftX + bottomInset} ${baseBottomY} ${cupLeftX + bottomInset} ${baseBottomY - 8}
    Z
  `;

  const innerInset = 3;
  const liquidTopY = baseTopY + 5;
  const liquidPath = `
    M ${cupLeftX + innerInset} ${liquidTopY}
    L ${cupRightX - innerInset} ${liquidTopY}
    L ${cupRightX - bottomInset - innerInset + 1} ${baseBottomY - 9}
    Q ${cupRightX - bottomInset - innerInset + 1} ${baseBottomY - 3} ${cupRightX - bottomInset - 9} ${baseBottomY - 3}
    L ${cupLeftX + bottomInset + 9} ${baseBottomY - 3}
    Q ${cupLeftX + bottomInset + innerInset - 1} ${baseBottomY - 3} ${cupLeftX + bottomInset + innerInset - 1} ${baseBottomY - 9}
    Z
  `;

  return (
    <svg
      viewBox="0 0 140 140"
      className={resolvedClassName}
      role="img"
      aria-label={`${artKey.replace(/-/g, ' ')} (${size}, ${
        isIced ? 'Iced' : 'Hot'
      })`}
    >
      <defs>
        {/* Ceramic matte glaze gradient lit from top-left */}
        <linearGradient id={`ceramic-${uid}`} x1="8%" y1="5%" x2="92%" y2="95%">
          <stop offset="0%" stopColor="var(--art-ceramic-top)" />
          <stop offset="55%" stopColor="var(--art-ceramic-top)" />
          <stop offset="100%" stopColor="var(--art-ceramic-bottom)" />
        </linearGradient>

        {/* Multi-band liquid gradient */}
        <linearGradient id={`liq-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={topLayerColor} />
          <stop offset="34%" stopColor={midLayerColor} />
          <stop offset="100%" stopColor={bottomLayerColor} />
        </linearGradient>

        {/* Top-left studio key light reflection across glass/ceramic */}
        <linearGradient id={`keylight-${uid}`} x1="0%" y1="0%" x2="100%" y2="30%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={isIced ? '0.52' : '0.38'} />
          <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.08" />
        </linearGradient>

        {/* Ice cube translucent gradient */}
        <linearGradient id={`ice-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.78" />
          <stop offset="60%" stopColor="#F5F9FA" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#D6E6E8" stopOpacity="0.25" />
        </linearGradient>

        {/* Fine feTurbulence microfoam texture */}
        <filter id={`foam-${uid}`} x="0%" y="0%" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.9"
            numOctaves="2"
            result="noise"
          />
          <feColorMatrix
            type="matrix"
            values="0 0 0 0 0.78  0 0 0 0 0.56  0 0 0 0 0.36  0 0 0 0.22 0"
          />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>

        <clipPath id={`clip-liq-${uid}`}>
          <path d={liquidPath} />
        </clipPath>
      </defs>

      {/* Soft category-tinted arch/blob backdrop */}
      {showBackdrop && (
        <path
          d="M25 110 C21 60, 35 20, 70 20 C105 20, 119 60, 115 110 C112 121, 28 121, 25 110 Z"
          fill={backdropFill}
          opacity="0.88"
        />
      )}

      {/* Soft elliptical contact shadow + warm counter reflection */}
      <ellipse cx="72" cy="111" rx="37" ry="8.5" fill="var(--art-shadow)" />
      <ellipse cx="64" cy="114" rx="25" ry="3.5" fill="var(--art-reflection)" opacity="0.5" />

      {/* Soft low-opacity steam wisps for hot drinks */}
      {!isIced && (
        <g
          fill="none"
          stroke="var(--muted)"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.32"
        >
          <path
            d={`M56 ${baseTopY - 7} C51 ${baseTopY - 15}, 61 ${baseTopY - 21}, 56 ${baseTopY - 28}`}
          />
          <path
            d={`M70 ${baseTopY - 9} C65 ${baseTopY - 18}, 76 ${baseTopY - 24}, 70 ${baseTopY - 32}`}
          />
          <path
            d={`M83 ${baseTopY - 6} C79 ${baseTopY - 14}, 87 ${baseTopY - 19}, 83 ${baseTopY - 25}`}
          />
        </g>
      )}

      {/* Ceramic saucer under hot ceramic cups */}
      {!isIced && (
        <ellipse
          cx="70"
          cy="107"
          rx="36"
          ry="6.5"
          fill={`url(#ceramic-${uid})`}
          stroke="var(--art-glass-stroke)"
          strokeWidth="0.9"
        />
      )}

      {/* Ceramic handle on right side for hot cups */}
      {!isIced && (
        <path
          d={`M ${cupRightX - 2} ${baseTopY + 13} C ${cupRightX + 16} ${
            baseTopY + 13
          }, ${cupRightX + 15} ${baseBottomY - 15}, ${cupRightX - 5} ${
            baseBottomY - 15
          }`}
          fill="none"
          stroke={`url(#ceramic-${uid})`}
          strokeWidth="6.5"
          strokeLinecap="round"
        />
      )}

      {/* Vessel body: translucent glass when Iced, matte ceramic when Hot */}
      {isIced ? (
        <>
          {/* Glass back wall */}
          <path
            d={vesselPath}
            fill="rgba(255, 255, 255, 0.28)"
            stroke="var(--art-glass-stroke)"
            strokeWidth="1.3"
          />
          {/* Smooth gradient liquid layers */}
          <g clipPath={`url(#clip-liq-${uid})`}>
            <rect
              x={cupLeftX}
              y={liquidTopY}
              width={cupWidth}
              height={cupHeight}
              fill={`url(#liq-${uid})`}
              opacity={isClearLiquid ? '0.72' : '0.95'}
            />
            {/* Soft swirled espresso-into-milk cascade for iced latte/matcha/chai */}
            {(artKey === 'iced-latte' ||
              artKey === 'matcha-latte' ||
              artKey === 'chai-latte' ||
              artKey === 'mocha') && (
              <path
                d={`M ${cupLeftX} ${liquidTopY} L ${cupRightX} ${liquidTopY} L ${cupRightX} ${
                  liquidTopY + Math.round(cupHeight * 0.42)
                } C ${cupLeftX + 42} ${
                  liquidTopY + Math.round(cupHeight * 0.54)
                }, ${cupLeftX + 18} ${
                  liquidTopY + Math.round(cupHeight * 0.28)
                }, ${cupLeftX} ${
                  liquidTopY + Math.round(cupHeight * 0.46)
                } Z`}
                fill={topLayerColor}
                opacity="0.88"
              />
            )}

            {/* Translucent rounded ice cubes with refraction highlights */}
            <g>
              <rect
                x={cupLeftX + 9}
                y={liquidTopY + 5}
                width="17"
                height="16"
                rx="4.5"
                fill={`url(#ice-${uid})`}
                stroke="rgba(255,255,255,0.75)"
                strokeWidth="1"
                transform={`rotate(-9 ${cupLeftX + 17} ${liquidTopY + 13})`}
              />
              <rect
                x={cupLeftX + 31}
                y={liquidTopY + 7}
                width="18"
                height="16"
                rx="4.5"
                fill={`url(#ice-${uid})`}
                stroke="rgba(255,255,255,0.75)"
                strokeWidth="1"
                transform={`rotate(11 ${cupLeftX + 40} ${liquidTopY + 15})`}
              />
              <rect
                x={cupLeftX + 19}
                y={liquidTopY + 23}
                width="17"
                height="15"
                rx="4.5"
                fill={`url(#ice-${uid})`}
                stroke="rgba(255,255,255,0.65)"
                strokeWidth="0.9"
                transform={`rotate(4 ${cupLeftX + 27} ${liquidTopY + 30})`}
              />
            </g>

            {/* Effervescent bubbles for sparkling water */}
            {artKey === 'sparkling-water' && (
              <g fill="#FFFFFF" opacity="0.75">
                <circle cx="58" cy={baseBottomY - 16} r="1.6" />
                <circle cx="64" cy={baseBottomY - 28} r="1.2" />
                <circle cx="76" cy={baseBottomY - 22} r="1.8" />
                <circle cx="71" cy={baseBottomY - 38} r="1.3" />
                <circle cx="61" cy={baseBottomY - 46} r="1.5" />
              </g>
            )}
          </g>

          {/* Top foam/crema meniscus ellipse */}
          <ellipse
            cx="70"
            cy={liquidTopY}
            rx={cupWidth / 2 - 3}
            ry="4.2"
            fill={cremaColor}
            opacity="0.85"
          />

          {/* Glass specular key-light reflection & thin left edge highlight */}
          <path d={vesselPath} fill={`url(#keylight-${uid})`} />
          <path
            d={`M ${cupLeftX + 4} ${baseTopY + 6} L ${cupLeftX + bottomInset + 3} ${
              baseBottomY - 10
            }`}
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.65"
          />

          {/* Condensation droplets on cold glass exterior */}
          <g fill="#FFFFFF" opacity="0.65">
            <circle cx={cupLeftX + 13} cy={baseTopY + 34} r="1.3" />
            <ellipse cx={cupLeftX + 16} cy={baseTopY + 46} rx="1.1" ry="1.7" />
            <circle cx={cupRightX - 14} cy={baseTopY + 29} r="1.2" />
            <ellipse cx={cupRightX - 17} cy={baseTopY + 44} rx="1" ry="1.6" />
            <circle cx="71" cy={baseTopY + 51} r="1.1" />
          </g>

          {/* Glass top rim ellipse */}
          <ellipse
            cx="70"
            cy={baseTopY}
            rx={cupWidth / 2}
            ry="4.5"
            fill="rgba(255,255,255,0.22)"
            stroke="var(--art-glass-stroke)"
            strokeWidth="1.2"
          />
        </>
      ) : (
        <>
          {/* Matte glazed ceramic body */}
          <path
            d={vesselPath}
            fill={`url(#ceramic-${uid})`}
            stroke="var(--art-glass-stroke)"
            strokeWidth="1.1"
          />
          {/* Key-light wrap shading across ceramic */}
          <path d={vesselPath} fill={`url(#keylight-${uid})`} />

          {/* Left ceramic highlight */}
          <path
            d={`M ${cupLeftX + 5} ${baseTopY + 8} L ${cupLeftX + bottomInset + 4} ${
              baseBottomY - 12
            }`}
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.48"
          />

          {/* Ceramic rim + visible crema/microfoam meniscus at top */}
          <ellipse
            cx="70"
            cy={baseTopY}
            rx={cupWidth / 2}
            ry="6.5"
            fill="var(--art-ceramic-rim)"
            stroke="var(--art-glass-stroke)"
            strokeWidth="1"
          />
          <ellipse
            cx="70"
            cy={baseTopY + 0.5}
            rx={cupWidth / 2 - 3.5}
            ry="4.8"
            fill={cremaColor}
          />
          {/* feTurbulence microfoam texture over the drink meniscus */}
          <ellipse
            cx="70"
            cy={baseTopY + 0.5}
            rx={cupWidth / 2 - 3.5}
            ry="4.8"
            filter={`url(#foam-${uid})`}
          />

          {/* Latte art rosetta heart on milk-based hot drinks */}
          {(artKey === 'latte' ||
            artKey === 'cappuccino' ||
            artKey === 'flat-white' ||
            artKey === 'cortado' ||
            artKey === 'matcha-latte' ||
            artKey === 'mocha' ||
            artKey === 'chai-latte' ||
            artKey === 'hot-chocolate') && (
            <path
              d={`M 70 ${baseTopY + 2.8} C 65 ${baseTopY - 0.5}, 61 ${
                baseTopY - 1.5
              }, 66 ${baseTopY - 2.4} C 68 ${baseTopY - 2.6}, 70 ${
                baseTopY - 1
              }, 70 ${baseTopY - 1} C 70 ${baseTopY - 1}, 72 ${
                baseTopY - 2.6
              }, 74 ${baseTopY - 2.4} C 79 ${baseTopY - 1.5}, 75 ${
                baseTopY - 0.5
              }, 70 ${baseTopY + 2.8} Z`}
              fill={milkColors.top}
              opacity="0.92"
            />
          )}
        </>
      )}

      {/* Minimal linen tea tag when tea-cup */}
      {isTea && (
        <g>
          <path
            d={`M 84 ${baseTopY + 1} Q 94 ${baseTopY - 2} 96 ${baseTopY + 15}`}
            fill="none"
            stroke="var(--ink-2)"
            strokeWidth="1.1"
          />
          <rect
            x="91"
            y={baseTopY + 15}
            width="10"
            height="12"
            rx="2.5"
            fill="var(--brand)"
          />
        </g>
      )}
    </svg>
  );
};
