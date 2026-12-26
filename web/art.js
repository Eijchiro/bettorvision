// The icon set.
const P = {
  home: 'M4 11l8-7 8 7v8a1 1 0 01-1 1h-4v-6H9v6H5a1 1 0 01-1-1z', games: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', best: 'M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8z', finder: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4',
  parlay: 'M9 14l6-6M8 10l-3 3a4 4 0 006 6l2-2M16 14l3-3a4 4 0 00-6-6l-2 2', injuries: 'M12 5v14M5 12h14M4 4h16v16H4z', results: 'M4 20V10M10 20V4M16 20v-7M21 20H3', preferences: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', more: 'M5 12h.01M12 12h.01M19 12h.01', pin: 'M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11zM12 12a2 2 0 100-4 2 2 0 000 4', clock: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2', next: 'M9 5l7 7-7 7', prev: 'M15 5l-7 7 7 7', ok: 'M5 12l5 5 9-10', no: 'M6 6l12 12M18 6L6 18', pause: 'M8 5v14M16 5v14', play: 'M8 5l11 7-11 7z', link: 'M9 6H5v13h13v-4M13 4h7v7M20 4l-9 9',
};
export const icon = (n, s = 20) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${n === 'more' ? 4 : 1.900}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n]}"/></svg>`;
