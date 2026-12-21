const icon = (path: string) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
);
export const ICONS = {
  undo: icon('M6 3 2.5 6.5 6 10M3 6.5h6a4 4 0 0 1 0 8H7'), redo: icon('m10 3 3.5 3.5L10 10M13 6.5H7a4 4 0 0 0 0 8h2'),
  left: icon('M2 3h12M2 6.5h7M2 10h12M2 13.5h7'), center: icon('M2 3h12M4.5 6.5h7M2 10h12M4.5 13.5h7'), right: icon('M2 3h12M7 6.5h7M2 10h12M7 13.5h7'), justify: icon('M2 3h12M2 6.5h12M2 10h12M2 13.5h12'),
  bullets: icon('M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01'), numbers: icon('M7 4h7M7 8h7M7 12h7M2 3l1-.5V6M2 10.5c0-1 2-1 2 .2 0 .8-2 1.2-2 2.3h2'),
  indent: icon('M2 3h12M8 6.5h6M8 10h6M2 13.5h12M2 6l2.5 2.2L2 10.5'), outdent: icon('M2 3h12M8 6.5h6M8 10h6M2 13.5h12M4.5 6 2 8.2l2.5 2.3'),
  more: icon('M2 3h12M2 6.5h12M8 10v4.5M5.5 12.2 8 14.5l2.5-2.3'), find: icon('M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9M10.5 10.5 14 14'),
  menu: icon('M2.5 4h11M2.5 8h11M2.5 12h11'), keyboard: icon('M1.5 4h13v8h-13zM4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M5 9.5h6'),
  dots: icon('M3 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0M7 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0M11 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0'), plus: icon('M8 3v10M3 8h10'),
  up: icon('m3.5 10 4.5-4.5 4.5 4.5'), down: icon('m3.5 6 4.5 4.5L12.5 6'), close: icon('m4 4 8 8M12 4l-8 8'),
  table: icon('M2 3h12v10H2zM2 6.5h12M2 9.8h12M6 3v10M10 3v10'), picture: icon('M2 3h12v10H2zM2 11l3.5-3.5L9 11l2-2 3 3M10.5 6h.01'), remove: icon('M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9'),
  rowAbove: icon('M2 9h12v4.5H2zM8 1.8v5M5.5 4.3h5'), rowBelow: icon('M2 2.5h12V7H2zM8 9.2v5M5.5 11.7h5'), columnBefore: icon('M9.5 2H14v12H9.5zM1.5 8h5.4M4.2 5.4v5.2'), columnAfter: icon('M2 2h4.5v12H2zM9 8h5.4M11.7 5.4v5.2'),
  deleteRow: icon('M2 2.5h12V7H2zM6 10l4 4M10 10l-4 4'), deleteColumn: icon('M2 2h4.5v12H2zM9.5 6l4 4M13.5 6l-4 4'),
  merge: icon('M2 3h12v10H2zM4.5 8h2.2M5.6 6.6 7 8 5.6 9.4M11.5 8H9.3M10.4 6.6 9 8l1.4 1.4'), split: icon('M2 3h12v10H2zM8 3v10M8 8H4.5m1.3-1.3L4.5 8l1.3 1.3M8 8h3.5m-1.3-1.3L11.5 8l-1.3 1.3'),
  narrower: icon('M2 3v10M14 3v10M4 8h3M5.6 6.4 7.2 8 5.6 9.6M12 8H9m1.4-1.6L8.8 8l1.6 1.6'), wider: icon('M8 3v10M6.5 8h-5m1.6-1.6L1.5 8l1.6 1.6M9.5 8h5m-1.6-1.6L14.5 8l-1.6 1.6'), even: icon('M2 3h12v10H2zM6 3v10M10 3v10'),
  shorter: icon('M3 2h10M3 14h10M8 4v3M6.4 5.6 8 7.2l1.6-1.6M8 12V9m-1.6 1.4L8 8.8l1.6 1.6'), taller: icon('M3 8h10M8 6.5v-5M6.4 3.1 8 1.5l1.6 1.6M8 9.5v5m-1.6-1.6L8 14.5l1.6-1.6'), auto: icon('M3 2h10M3 14h10M5.5 11 8 5l2.5 6M6.3 9.2h3.4'),
  header: icon('M2 3h12v10H2zM2 4.2h12M2 5.4h12M2 6.6h12M8 6.6V13'), below: icon('M2 2.5h12M2 5.5h8M4 8.5h8v5H4z'), wrap: icon('M2 3h6v6H2zM10.5 3.5H14M10.5 6H14M10.5 8.5H14M2 12h12'), crop: icon('M4.5 1.5v10h10M1.5 4.5h10v10'),
  page: icon('M4 1.5h5.5L13 5v9.5H4zM9.5 1.5V5H13M6.5 8h4M6.5 11h4'), print: icon('M4.5 6V2h7v4M4.5 11.5H2V6h12v5.5h-2.5M4.5 9.5h7V14h-7z'),
  pageBreak: icon('M3 1.5v4h10v-4M3 14.5v-4h10v4M1.5 8h2M5.5 8h2M9.5 8h2M13 8h1.5'), replace: icon('M2 4.5h7M6.5 2 9 4.5 6.5 7M14 11.5H7M9.5 9 7 11.5 9.5 14'),
  portrait: icon('M4.5 1.5h7v13h-7z'), landscape: icon('M1.5 4.5h13v7h-13z'), fold: icon('m4 10 4-4 4 4'), unfold: icon('M8 2v8M5 7l3 3 3-3M3 14h10'),
  paste: icon('M5.5 3H3.5v11.5h9V3h-2M5.5 2h5v2.5h-5zM6 8.5h4M6 11h4'), cut: icon('M4.5 14.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4M11.5 14.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6 11 12 1.5M10 11 4 1.5'),
  copy: icon('M5.5 5.5h8v9h-8zM10.5 5.5v-3h-8v9h3'), painter: icon('M2.5 2h9v3.5h-9zM11.5 3.5H14v3.5H8v2M7 9h2v5.5H7z'),
  clear: icon('M3 3.5h8M7 3.5 5 12.5M9.5 9.5l4 4M13.5 9.5l-4 4'), grow: icon('M2 13.5 5.5 3l3.5 10.5M3.2 10h4.6M12 3v5M9.5 5.5h5'), shrink: icon('M2 13.5 5.5 3l3.5 10.5M3.2 10h4.6M9.5 5.5h5'),
  highlight: icon('M3.5 11 9.5 3l3 2.3-6 8M3.5 11l3 2.3M3.5 11l-1 2.5h3'), color: icon('M4 11.5 8 2l4 9.5M5.4 8.2h5.2'), caret: icon('m5 6.5 3 3 3-3'),
  ltr: icon('M11 2H7a2.5 2.5 0 0 0 0 5h1M8 2v7M11 2v7M3 12.5h10m-2.5-2 2.5 2-2.5 2'), rtl: icon('M11 2H7a2.5 2.5 0 0 0 0 5h1M8 2v7M11 2v7M13 12.5H3m2.5-2-2.5 2 2.5 2'),
};
