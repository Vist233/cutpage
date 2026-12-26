// Line icons on a grid of 24. Drawn here, so that the file needs nothing from elsewhere.
const PATHS = {
  select: '<path d="M6 3.5l12.500 9-5.700 1-3 5.500z"/>', blade: '<path d="M7 3.500h10v10l-10 5zM7 9.500h10M12 6.500v0"/>',
  cutLeft: '<path d="M12 3v18M15.500 7H20v10h-4.500"/><path d="M8.500 7H4v10h4.500" stroke-dasharray="1.500 3"/>', cutRight: '<path d="M12 3v18M8.500 7H4v10h4.500"/><path d="M15.500 7H20v10h-4.500" stroke-dasharray="1.500 3"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke-linejoin="round"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3.4"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', folder: '<path d="M3.5 18.5v-12h6l2 2.5h9v9.5z"/>', export: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 15v4.5h15V15"/>',
  split: '<path d="M12 3v18M8 7H3.5v10H8M16 7h4.5v10H16"/>', copy: '<path d="M8.5 8.5h11v11h-11zM15.5 5v-.5h-11v11H5"/>', trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/>',
  text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>', subtitles: '<path d="M3.5 5.5h17v13h-17zM7 14.5h4M13.5 14.5H17M7 11h2M11.5 11H17"/>', pauses: '<path d="M3 12h1.5M7 8v8M10 5v14M17 8v8M20.500 11v2"/><path d="M13.500 4v16" stroke-dasharray="2 2.500"/>', mic: '<path d="M9 5.500a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
  undo: '<path d="M8.500 5 4 9.500 8.500 14M4 9.500h10a5 5 0 0 1 0 10h-3"/>', redo: '<path d="M15.500 5 20 9.500 15.500 14M20 9.500H10a5 5 0 0 0 0 10h3"/>',
  lock: '<path d="M6 10.500h12v9H6zM8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>', mute: '<path d="M4 9.500v5h3.500l4.500 4v-13l-4.500 4zM16 9.500l5 5M21 9.500l-5 5"/>', between: '<path d="M4.500 5v14M19.500 5v14M8 12h8M10.500 9.500 8 12l2.500 2.500M13.500 9.500 16 12l-2.500 2.500"/>', note: '<path d="M4 5h16v11h-9l-4 4v-4H4z"/>',
  back: '<path d="M14.500 5.500 8 12l6.500 6.500"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', music: '<path d="M9 17.500V6l10-2v11.500"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/>', spark: '<path d="M12 3.500 14 10l6.500 2-6.500 2-2 6.500-2-6.500L3.500 12 10 10z" fill="currentColor" stroke-linejoin="round"/>', check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2.5 12H5M19 12h2.5M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>', moon: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/>',
};
export function icon(name) { const box = document.createElement("span"); box.className = "icon"; box.ariaHidden = "true"; box.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">${PATHS[name]}</svg>`; return box; }
