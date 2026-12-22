// White pictograms in the manner of US highway service signs (48x48).
const P = {
  oil: '<path d="M24 5c7 10 12 16 12 23a12 12 0 0 1-24 0c0-7 5-13 12-23z"/><path d="M4 41c4-3 8-3 12 0s8 3 12 0 8-3 16 0v3H4z"/>',
  spikes: '<path d="M3 38h42v5H3zM5 36l5-20 5 20zM16 36l5-26 5 26zM27 36l5-20 5 20zM37 36l4-14 4 14z"/>',
  smoke: '<circle cx="16" cy="29" r="10"/><circle cx="29" cy="24" r="12"/><circle cx="37" cy="33" r="8"/><path d="M8 34h34v7H12z"/><circle cx="13" cy="12" r="4"/>',
  emp: '<path d="M27 3 11 27h11l-4 18 19-26H25z"/>',
  barrel: '<path d="M12 6h24v6H12zM10 14h28v8H10zM10 24h28v8H10zM12 34h24v8H12z"/>',
  decoy: '<path d="M21 22h6v22h-6z"/><path d="M24 2l3 9 8-5-5 8 9 3-9 3 1 2H17l1-2-9-3 9-3-5-8 8 5z"/>',
  magnet: '<path d="M8 6h10v18a6 6 0 0 0 12 0V6h10v18a16 16 0 0 1-32 0zM8 6"/><path d="M8 10h10v4H8zM30 10h10v4H30z" fill="var(--sign)"/>',
  cable: '<circle cx="10" cy="24" r="8"/><circle cx="38" cy="24" r="8"/><path d="M14 21h20v6H14z"/><circle cx="10" cy="24" r="3" fill="var(--sign)"/><circle cx="38" cy="24" r="3" fill="var(--sign)"/>',
  horn: '<path d="M4 19h8L30 8v32L12 29H4z"/><path d="M34 16c5 4 5 12 0 16M38 10c9 7 9 21 0 28" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>',
  engine: '<path d="M14 8h20v5H14zM18 13h12v5H18zM8 18h30v7h6v12h-6v5H14l-6-6H4V24h4z"/>',
  tires: '<circle cx="24" cy="24" r="20"/><circle cx="24" cy="24" r="10" fill="var(--sign)"/><circle cx="24" cy="24" r="5"/>',
  cage: '<path d="M4 40V24L14 8h20l10 16v16h-6V26H10v14zM14 21h20l-4-8H18z"/>',
  nitro: '<path d="M19 3h10v6H19zM15 12h18a5 5 0 0 1 5 5v23a5 5 0 0 1-5 5H15a5 5 0 0 1-5-5V17a5 5 0 0 1 5-5z"/><path d="M17 36V21h4l6 9v-9h4v15h-4l-6-9v9z" fill="var(--sign)"/>',
  pickup: '<path d="M4 13h40v22H4z"/><circle cx="24" cy="24" r="7" fill="var(--sign)"/><path d="M22 19h4v10h-4z"/>',
  trunk: '<path d="M5 26 12 8l26 4-2 6-22-3-4 11h34v14H5zM10 31v5h6v-5zM32 31v5h6v-5z"/>',
  payload: '<path d="M3 14h26v20H3zM31 20h8l6 8v6H31z"/><circle cx="12" cy="37" r="6"/><circle cx="36" cy="37" r="6"/>',
  scanner: '<path d="M30 2h4v12h-4zM12 14h24v31H12z"/><path d="M16 19h16v8H16zM16 31h4v4h-4zM22 31h4v4h-4zM28 31h4v4h-4z" fill="var(--sign)"/>',
  repair: '<path d="M42 11a11 11 0 0 1-14 14L14 41a5 5 0 0 1-7-7l16-14A11 11 0 0 1 37 6l-7 7 1 5 5 1z"/>',
};
export const icon = (k) => `<svg viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">${P[k] || P.engine}</svg>`;
export const shield = (n, cls = '') => `<svg class="shield ${cls}" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 97C8 80 2 40 14 6c10 5 24 6 36-2 12 8 26 7 36 2 12 34 6 74-36 91z" fill="#f3eee0"/><path d="M50 91C14 76 7 45 16 28h68c9 17 2 48-34 63z" fill="#1f4f96"/><path d="M17.500 24.500c-.5-5 .3-9 1.500-12.500 10 3.500 21 3 31-3 10 6 21 6.500 31 3 1.200 3.500 2 7.500 1.500 12.500z" fill="#b3262e"/><text x="50" y="68" text-anchor="middle" font-size="${String(n).length > 2 ? 28 : 36}" font-weight="900" fill="#f3eee0">${n}</text></svg>`;
