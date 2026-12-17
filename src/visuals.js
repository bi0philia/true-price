/**
 * Crisp inline SVG product illustrations by material type.
 * Used for preset products and as a clean fallback when external photo URLs are unavailable.
 */

const SVG_TEMPLATES = {
  pp_cup_composite: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#FEF2F2"/>
      <path d="M48 10L44 24" stroke="#DC2626" stroke-width="3.5" stroke-linecap="round"/>
      <ellipse cx="40" cy="24" rx="18" ry="5" fill="#E2E8F0" stroke="#475569" stroke-width="2"/>
      <path d="M23 25L27 65C27.4 67.8 33 70 40 70C47 70 52.6 67.8 53 65L57 25" fill="#78350F" stroke="#475569" stroke-width="2"/>
      <path d="M25.5 39H54.5L53.2 55H26.8L25.5 39Z" fill="#FEF3C7"/>
      <circle cx="40" cy="47" r="4.5" fill="#92400E"/>
      <path d="M22 24H58" stroke="#94A3B8" stroke-width="2"/>
    </svg>`,
  aluminum_can: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#ECFDF5"/>
      <path d="M26 20C26 17.5 32 16 40 16C48 16 54 17.5 54 20V62C54 64.5 48 66 40 66C32 66 26 64.5 26 62V20Z" fill="#10B981" stroke="#065F46" stroke-width="2"/>
      <ellipse cx="40" cy="19" rx="13" ry="3.2" fill="#D1FAE5" stroke="#065F46" stroke-width="1.8"/>
      <rect x="27" y="34" width="26" height="16" fill="#047857" opacity="0.35"/>
      <path d="M34 42H46" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M37 46H43" stroke="#D1FAE5" stroke-width="2" stroke-linecap="round"/>
      <path d="M31 23V61" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.35"/>
    </svg>`,
  steel_can: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#F0F9FF"/>
      <path d="M25 25C25 22.5 31.7 21 40 21C48.3 21 55 22.5 55 25V60C55 62.5 48.3 64 40 64C31.7 64 25 62.5 25 60V25Z" fill="#0284C7" stroke="#0C4A6E" stroke-width="2"/>
      <ellipse cx="40" cy="24" rx="14" ry="3.2" fill="#E0F2FE" stroke="#0C4A6E" stroke-width="1.8"/>
      <path d="M26 37H54V50H26V37Z" fill="#BAE6FD" opacity="0.3"/>
      <circle cx="40" cy="43.5" r="5" fill="#FDE68A"/>
      <path d="M30 28V59" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.35"/>
    </svg>`,
  pet_clear: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#EFF6FF"/>
      <rect x="34" y="10" width="12" height="6" rx="2" fill="#2563EB" stroke="#1E3A8A" stroke-width="1.8"/>
      <path d="M35 16L27 28V64C27 66.2 32.8 68 40 68C47.2 68 53 66.2 53 64V28L45 16H35Z" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="2"/>
      <path d="M28 36H52V63C52 64.8 46.6 66.5 40 66.5C33.4 66.5 28 64.8 28 63V36Z" fill="#78350F" opacity="0.75"/>
      <path d="M32 30V60" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" opacity="0.5"/>
    </svg>`,
  pet_colored: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#FFFBEB"/>
      <rect x="34" y="10" width="12" height="6" rx="2" fill="#D97706" stroke="#78350F" stroke-width="1.8"/>
      <path d="M35 16L27 28V64C27 66.2 32.8 68 40 68C47.2 68 53 66.2 53 64V28L45 16H35Z" fill="#FEF3C7" stroke="#B45309" stroke-width="2"/>
      <rect x="27" y="33" width="26" height="22" fill="#F59E0B" stroke="#B45309" stroke-width="1.5"/>
      <path d="M33 44H47" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/>
    </svg>`,
  glass_bottle: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#F5F3FF"/>
      <rect x="34" y="10" width="12" height="6" rx="1.5" fill="#4C1D95"/>
      <path d="M35 16V25L26 35V64C26 66.2 32 68 40 68C48 68 54 66.2 54 64V35L45 25V16H35Z" fill="#5B21B6" fill-opacity="0.18" stroke="#5B21B6" stroke-width="2"/>
      <path d="M27.5 38H52.5V63C52.5 64.8 46.8 66.5 40 66.5C33.2 66.5 27.5 64.8 27.5 63V38Z" fill="#451A03" opacity="0.82"/>
      <rect x="31" y="44" width="18" height="12" rx="2" fill="#EDE9FE"/>
    </svg>`,
  aseptic_pack: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#FFF7ED"/>
      <path d="M51 12L48 22" stroke="#EA580C" stroke-width="3" stroke-linecap="round"/>
      <rect x="25" y="22" width="30" height="44" rx="3" fill="#FDBA74" stroke="#9A3412" stroke-width="2"/>
      <path d="M25 28L40 22L55 28" stroke="#9A3412" stroke-width="1.8"/>
      <rect x="30" y="36" width="20" height="14" rx="2" fill="#FFFFFF"/>
      <circle cx="40" cy="43" r="4" fill="#9A3412"/>
    </svg>`,
  composite_film_pouch: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#FDF2F8"/>
      <path d="M22 18H58L55 62H25L22 18Z" fill="#EC4899" fill-opacity="0.2" stroke="#BE185D" stroke-width="2"/>
      <path d="M22 23H58M25 57H55" stroke="#BE185D" stroke-width="1.5" stroke-dasharray="3 2"/>
      <rect x="30" y="33" width="20" height="14" rx="3" fill="#FFFFFF" stroke="#BE185D" stroke-width="1.5"/>
    </svg>`,
  pp_food_tray: `
    <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="80" height="80" rx="16" fill="#FEF2F2"/>
      <ellipse cx="40" cy="30" rx="22" ry="7" fill="#FFFFFF" stroke="#B91C1C" stroke-width="2"/>
      <path d="M18 30L23 56C24 60 31 63 40 63C49 63 56 60 57 56L62 30" fill="#FCA5A5" stroke="#B91C1C" stroke-width="2"/>
      <path d="M26 44H54" stroke="#B91C1C" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`,
};

/**
 * Returns a data URI for the material illustration SVG.
 */
export function getMaterialIllustrationDataUri(materialId) {
  const svg = SVG_TEMPLATES[materialId] || SVG_TEMPLATES.pp_cup_composite;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg.trim())}`;
}
