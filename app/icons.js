const paths = {
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6C12 12.4 12 13 12 14m0 3h.01',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  camera: 'M3 5h11q2 0 2 2v10q0 2-2 2H3q-2 0-2-2V7q0-2 2-2M16 10l6-4v12l-6-4z',
  folder: 'M3 18V6a2 2 0 0 1 2-2h5l2 3h7q2 0 2 2M2 19l2.5-8H23l-2.5 8q-.3 1-2 1H4q-2 0-2-1Z',
  play: 'M6 4q0-2 2-1l13 8q1.5 1 0 2L8 21q-2 1-2-1Z',
  pause: 'M5 4h4v16H5zM15 4h4v16h-4z',
  stop: 'M5 5h14v14H5z',
  fit: 'M3 3v6m0-6h6M21 3h-6m6 0v6M3 21v-6m0 6h6m12 0v-6m0 6h-6',
  minimize: 'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6',
  zoom: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6M7 10h6M10 7v6',
  minus: 'M5 12h14',
  down: 'M6 9l6 6 6-6',
  region: 'M3 7V3h4m10 0h4v4M3 17v4h4m10 0h4v-4M7 8h10v8H7z',
  plus: 'M12 5v14M5 12h14',
  decode: 'M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  sliders: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
  plot: 'M2 12h5l3-9 4 18 3-9h5',
  copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2M16 5V4q0-2-2-2H5Q3 2 3 4v10q0 2 2 2',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  close: 'M6 6l12 12M6 18 18 6',
  trash: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  check: 'M4 12l5 5L20 6',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2M8 10V7a4 4 0 0 1 8 0v3'
}

export const Icon = {
  props: ['name'],
  setup: () => ({ paths }),
  template: `<svg aria-hidden="true" viewBox="0 0 24 24" class="icon" stroke="currentColor"
    :fill="['play','pause','stop'].includes(name) ? 'currentColor' : 'none'"
    :stroke-width="name === 'more' ? 3.5 : 1.8" stroke-linecap="round" stroke-linejoin="round">
    <path :d="paths[name]" /></svg>`
}
