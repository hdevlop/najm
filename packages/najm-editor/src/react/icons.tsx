const icon = (path: string) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
);
export const ICONS = {
  undo: icon('M6 3 2.5 6.5 6 10M3 6.5h6a4 4 0 0 1 0 8H7'), redo: icon('m10 3 3.5 3.5L10 10M13 6.5H7a4 4 0 0 0 0 8h2'),
  left: icon('M2 3h12M2 6.5h7M2 10h12M2 13.5h7'), center: icon('M2 3h12M4.5 6.5h7M2 10h12M4.5 13.5h7'), right: icon('M2 3h12M7 6.5h7M2 10h12M7 13.5h7'), justify: icon('M2 3h12M2 6.5h12M2 10h12M2 13.5h12'),
  bullets: icon('M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01'), numbers: icon('M7 4h7M7 8h7M7 12h7M2 3l1-.5V6M2 10.5c0-1 2-1 2 .2 0 .8-2 1.2-2 2.3h2'),
  indent: icon('M2 3h12M8 6.5h6M8 10h6M2 13.5h12M2 6l2.5 2.2L2 10.5'), outdent: icon('M2 3h12M8 6.5h6M8 10h6M2 13.5h12M4.5 6 2 8.2l2.5 2.3'),
  more: icon('M2 3h12M2 6.5h12M8 10v4.5M5.5 12.2 8 14.5l2.5-2.3'), find: icon('M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9M10.5 10.5 14 14'),
  up: icon('m3.5 10 4.5-4.5 4.5 4.5'), down: icon('m3.5 6 4.5 4.5L12.5 6'), close: icon('m4 4 8 8M12 4l-8 8'),
  ltr: icon('M11 2H7a2.5 2.5 0 0 0 0 5h1M8 2v7M11 2v7M3 12.5h10m-2.5-2 2.5 2-2.5 2'), rtl: icon('M11 2H7a2.5 2.5 0 0 0 0 5h1M8 2v7M11 2v7M13 12.5H3m2.5-2-2.5 2 2.5 2'),
};
