export function getItemSvg(iconKey: string): string {
  switch (iconKey) {
    case 'sword_wood':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M22 5l5 5-12 12-5-5z" fill="#c78a4e" stroke="#4a2a12" stroke-width="1.8"/><path d="M9 19l4 4-6 4-2-2z" fill="#70401f" stroke="#361c0b" stroke-width="1.6"/><path d="M12 16l4 4" stroke="#f0d399" stroke-width="2.4" stroke-linecap="round"/></svg>`;
    case 'sword_maple':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M24 4l4 4-13 13-4-4z" fill="#ff9e3b" stroke="#5c210b" stroke-width="1.8"/><path d="M22 6l3 3-9 9" stroke="#fff3b8" stroke-width="1.6" fill="none"/><path d="M9 19l4 4-6 5-3-3z" fill="#b8441f" stroke="#471709" stroke-width="1.6"/><circle cx="12" cy="20" r="2.6" fill="#ffe270" stroke="#7a3210" stroke-width="1.2"/></svg>`;
    case 'sword_ember':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M23 3l6 6-14 14-6-6z" fill="#ff5b2e" stroke="#4a1109" stroke-width="1.8"/><path d="M17 9l6 6-5 5-6-6z" fill="#ffd154"/><path d="M7 21l4 4-5 4-3-3z" fill="#4f2a32" stroke="#1f0d12" stroke-width="1.6"/></svg>`;
    case 'sword_frost':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M25 3l4 4-15 15-4-4z" fill="#73e3ff" stroke="#184763" stroke-width="1.8"/><path d="M22 6l2 2-10 10" stroke="#ffffff" stroke-width="1.6" fill="none"/><path d="M8 20l4 4-5 5-3-3z" fill="#2d6485" stroke="#143247" stroke-width="1.6"/></svg>`;
    case 'sword_abyss':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M24 3l5 5-14 14-5-5z" fill="#a266ff" stroke="#220f3d" stroke-width="1.8"/><path d="M18 9l5 5-4 4-5-5z" fill="#f0baff"/><path d="M8 20l4 4-6 5-3-3z" fill="#3a295c" stroke="#170e29" stroke-width="1.6"/><circle cx="12" cy="20" r="2.2" fill="#ff66e0"/></svg>`;
    case 'armor_cloth':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M10 6l6 3 6-3 5 5-3 5-2-2v12H10V14l-2 2-3-5z" fill="#4f7ec7" stroke="#1c2f52" stroke-width="1.8"/><path d="M10 18h12" stroke="#f0c869" stroke-width="2.2"/></svg>`;
    case 'armor_maple':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 5l7 3 7-3 5 6-3 5-3-2v13H10V14l-3 2-3-5z" fill="#d96736" stroke="#521d0c" stroke-width="1.8"/><path d="M16 11l3 4-3 4-3-4z" fill="#ffe175"/></svg>`;
    case 'armor_ember':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 5l7 3 7-3 5 6-3 5-3-2v13H10V14l-3 2-3-5z" fill="#59333d" stroke="#210d14" stroke-width="1.8"/><path d="M16 11l4 5-4 6-4-6z" fill="#ff7c36"/><path d="M11 22h10" stroke="#ffd259" stroke-width="2"/></svg>`;
    case 'armor_abyss':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 5l7 3 7-3 5 6-3 5-3-2v13H10V14l-3 2-3-5z" fill="#413066" stroke="#170d2b" stroke-width="1.8"/><path d="M16 10l4 6-4 7-4-7z" fill="#c98cff"/><path d="M11 21h10" stroke="#ff73ea" stroke-width="2"/></svg>`;
    case 'badge_maple':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="11" fill="#2c446b" stroke="#f5c962" stroke-width="2.2"/><path d="M16 7l2.5 5.5 5-1.5-2.5 4.5 4 2-5.5 1.5-1.5 4.5-2-3.5-2 3.5-1.5-4.5-5.5-1.5 4-2-2.5-4.5 5 1.5z" fill="#ff7338" stroke="#ffe794" stroke-width="1"/></svg>`;
    case 'ring_star':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="18" r="8" fill="none" stroke="#ffd559" stroke-width="3.6"/><circle cx="16" cy="18" r="8" fill="none" stroke="#8c5a12" stroke-width="1"/><path d="M16 4l2.2 4.3 4.8.7-3.5 3.4.8 4.8-4.3-2.3-4.3 2.3.8-4.8L9 9l4.8-.7z" fill="#7be8ff" stroke="#1b4d6e" stroke-width="1.2"/></svg>`;
    case 'potion_red':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="13" y="4" width="6" height="4" rx="1" fill="#c9935b" stroke="#4d2c12" stroke-width="1.4"/><path d="M12 8h8v3l5 6a6 6 0 0 1-5 9H12a6 6 0 0 1-5-9l5-6z" fill="#ff546e" stroke="#471321" stroke-width="1.8"/><path d="M11 17c2-2 8-2 10 0" stroke="#ffb8c5" stroke-width="1.8" fill="none"/></svg>`;
    case 'potion_elixir':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="13" y="4" width="6" height="4" rx="1" fill="#ffe180" stroke="#5c4212" stroke-width="1.4"/><path d="M12 8h8v3l5 6a6 6 0 0 1-5 9H12a6 6 0 0 1-5-9l5-6z" fill="#54c4ff" stroke="#12385c" stroke-width="1.8"/><circle cx="16" cy="18" r="3.5" fill="#d9f6ff"/></svg>`;
    case 'potion_syrup':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="13" y="4" width="6" height="4" rx="1" fill="#d68f49" stroke="#522c0c" stroke-width="1.4"/><path d="M11 9h10l3 8v6a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3v-6z" fill="#ff9f38" stroke="#59220a" stroke-width="1.8"/><path d="M16 12l2 4 3 1-2 3 1 3-4-2-4 2 1-3-2-3 3-1z" fill="#fff1a6"/></svg>`;
    case 'scroll_town':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="7" y="6" width="18" height="20" rx="3" fill="#f7e5b7" stroke="#6b441f" stroke-width="1.8"/><path d="M11 12h10M11 16h10M11 20h6" stroke="#85562b" stroke-width="2" stroke-linecap="round"/><circle cx="20" cy="21" r="2.5" fill="#52c4ff"/></svg>`;
    case 'etc_slime':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 23c0-9 4-15 10-15s10 6 10 15c0 3-4 4-10 4s-10-1-10-4z" fill="#4ad2f7" stroke="#153c52" stroke-width="1.8"/><ellipse cx="12" cy="14" rx="3" ry="2" fill="#d1fbff"/><circle cx="13" cy="19" r="1.4" fill="#102536"/><circle cx="20" cy="19" r="1.4" fill="#102536"/></svg>`;
    case 'etc_shroom':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 18C6 9 11 6 16 6s10 3 11 12c-4 2-18 2-22 0z" fill="#f27229" stroke="#4d210b" stroke-width="1.8"/><path d="M11 19h10v6a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3z" fill="#ffeec7" stroke="#4d210b" stroke-width="1.6"/><circle cx="12" cy="12" r="2.2" fill="#ffe6b0"/><circle cx="20" cy="13" r="2" fill="#ffe6b0"/></svg>`;
    case 'etc_bat':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 18c4-8 12-12 22-9-2 5-3 10-6 14-4-3-10-3-16-5z" fill="#8b55b5" stroke="#261336" stroke-width="1.8"/><path d="M12 13l9 4" stroke="#d2a8f5" stroke-width="1.6"/></svg>`;
    case 'etc_fang':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M10 6l12 4-6 17-7-10z" fill="#bdf2ff" stroke="#22516b" stroke-width="1.8"/><path d="M14 10l4 2-3 9" stroke="#ffffff" stroke-width="1.6" fill="none"/></svg>`;
    case 'etc_core':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,4 26,16 16,28 6,16" fill="#9a5ff0" stroke="#231040" stroke-width="1.8"/><polygon points="16,9 21,16 16,23 11,16" fill="#f3bfff"/></svg>`;
    case 'sword_thorn':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M23 3l6 6-14 14-6-6z" fill="#3fcf78" stroke="#103b22" stroke-width="1.8"/><path d="M18 8l4 4-8 8-4-4z" fill="#a8ffcb"/><path d="M7 21l4 4-5 4-3-3z" fill="#4f3728" stroke="#1f120b" stroke-width="1.6"/></svg>`;
    case 'ring_slime':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="18" r="8" fill="none" stroke="#4ad2f7" stroke-width="3.6"/><circle cx="16" cy="18" r="8" fill="none" stroke="#144d63" stroke-width="1"/><circle cx="16" cy="9" r="4.5" fill="#70f3ff" stroke="#144d63" stroke-width="1.4"/></svg>`;
    case 'badge_frost':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,3 27,10 27,22 16,29 5,22 5,10" fill="#2c648f" stroke="#a6f2ff" stroke-width="2"/><polygon points="16,8 21,16 16,24 11,16" fill="#9cf3ff"/></svg>`;
    case 'ring_abyss':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="18" r="8.2" fill="none" stroke="#c870ff" stroke-width="3.8"/><path d="M11 10l5-6 5 6-5 4z" fill="#ffd966" stroke="#3c175e" stroke-width="1.4"/></svg>`;
    case 'potion_mana':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="13" y="4" width="6" height="4" rx="1" fill="#c9935b" stroke="#4d2c12" stroke-width="1.4"/><path d="M12 8h8v3l5 6a6 6 0 0 1-5 9H12a6 6 0 0 1-5-9l5-6z" fill="#3f8cff" stroke="#102754" stroke-width="1.8"/><path d="M11 17c2-2 8-2 10 0" stroke="#b8dcff" stroke-width="1.8" fill="none"/></svg>`;
    case 'potion_hero':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="13" y="3" width="6" height="4" rx="1" fill="#ffd966" stroke="#5c4212" stroke-width="1.4"/><path d="M11 7h10v3l5 7a6 6 0 0 1-5 10H11a6 6 0 0 1-5-10l5-7z" fill="#a855f7" stroke="#2f104d" stroke-width="1.8"/><circle cx="16" cy="18" r="4" fill="#ffe89e"/></svg>`;
    case 'pet_snack':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 14c0-4 3-7 8-7s8 3 8 7l2 6c1 3-1 6-5 6H11c-4 0-6-3-5-6z" fill="#f5a647" stroke="#5e2c0c" stroke-width="1.8"/><circle cx="13" cy="16" r="1.8" fill="#5e2c0c"/><circle cx="19" cy="16" r="1.8" fill="#5e2c0c"/><path d="M13 20c2 1.5 4 1.5 6 0" stroke="#5e2c0c" stroke-width="1.6" fill="none"/></svg>`;
    case 'scroll_star':
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="6" y="5" width="20" height="22" rx="3" fill="#fff0c4" stroke="#995b14" stroke-width="1.8"/><path d="M16 9l2 4.2 4.6.7-3.3 3.2.8 4.6-4.1-2.2-4.1 2.2.8-4.6-3.3-3.2 4.6-.7z" fill="#ffae2b" stroke="#6b3408" stroke-width="1.2"/></svg>`;
    default:
      return `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="10" fill="#ffd242" stroke="#8a5a10" stroke-width="2"/></svg>`;
  }
}
