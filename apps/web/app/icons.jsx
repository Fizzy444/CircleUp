const paths = {
  Chat: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.6A8.5 8.5 0 1 1 21 11.5Z",
  Overview: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  Events: "M4 6h16v14H4zM8 4v4m8-4v4M4 10h16",
  Map: "M19 10c0 4-7 10-7 10S5 14 5 10a7 7 0 0 1 14 0Zm-7-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  Album: "M4 4h16v16H4zM4 17l5-5 4 4 3-3 4 4M15 8h.01",
  Expenses: "M4 6h16v13H4zM4 10h16m-6 5h3",
  Calls: "M4 6h11v12H4zM15 10l5-3v10l-5-3",
  members:
    "M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-4m-5-6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-4a4 4 0 0 1 0 8",
  back: "m12 5-7 7 7 7M5 12h14",
  plus: "M12 5v14M5 12h14",
  close: "m6 6 12 12M6 18 18 6",
  send: "m4 4 16 8-16 8 3-8-3-8Zm3 8h13",
  reply: "m10 7-5 5 5 5m-5-5h9a5 5 0 0 1 5 5v2",
  more: "M12 5.25a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5Zm0 6a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5Zm0 6a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5Z",
  edit: "M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 1 1 3 3L12 15l-4 1 1-4 9.5-9.5Z",
  copy: "M9 9h11v11H9zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  delete: "M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5",
  logout: "M10 4H4v16h6m4-12 4 4-4 4m-5-4h11",
  hash: "M10 3 8 21m8-18-2 18M4 9h16M3 15h16",
  menu: "M4 6h16M4 12h16M4 18h16",
  phone:
    "M7 3H4c-1 0-1 2-1 3a15 15 0 0 0 15 15c1 0 3 0 3-1v-3l-5-2-2 2a12 12 0 0 1-7-7l2-2-2-5Z",
  hangup: "M3 16v-3a14 14 0 0 1 18 0v3h-5v-3a10 10 0 0 0-8 0v3H3Z",
  speaker: "M4 9h4l4-4v14l-4-4H4zm12 0q3 3 0 6m3-9q6 6 0 12",
  mic: "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0m-7 7v3m-3 0h6",
  micOff:
    "m3 3 18 18M9 9v2a3 3 0 0 0 5 2m1-3V6a3 3 0 0 0-5-2m-5 7a7 7 0 0 0 12 5m2-5a7 7 0 0 1-.2 2m-6.8 5v3m-3 0h6",
  headphones: "M4 14v-2a8 8 0 0 1 16 0v2M4 13h4v7H4zm12 0h4v7h-4z",
  headphonesOff:
    "m3 3 18 18M4 13h4v7H4v-8a8 8 0 0 1 2-5m4-3a8 8 0 0 1 10 8v5m-4-4h4",
  cameraOff: "m3 3 18 18M4 7v11h11v-3m0-5 5-3v9M8 6h7v4",
  shareScreen: "M4 4h16v12H4zm8 5v7m-3-4 3-3 3 3m-6 8h6",
  endCall: "M8 4h8l4 4v8l-4 4H8l-4-4V8zm2 6 4 4m0-4-4 4",
  signal: "M4 18v2m5-6v6m5-10v10m5-15v15",
  accountSettings:
    "M10 3h4l1 3 3 1 3-1 1 3-2 2v3l2 2-2 3-3-1-2 1-1 3h-4l-1-3-3-1-3 1-1-3 2-2v-3L2 9l2-3 3 1 2-1zm5 9a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z",
  download: "M12 4v10m-4-4 4 4 4-4M5 15v5h14v-5",
  settings: "M5 5v14m7-14v14m7-14v14M3 9h4m3 6h4m3-6h4",
  split: "M3 5h18v14H3zm11 0v14",
  callFrame: "M3 5h18v14H3z",
  maximize: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
  minimize: "M4 9h5V4m11 5h-5V4M9 20v-5H4m11 5v-5h5",
  userPlus:
    "M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm11-3v6m3-3h-6",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35",
  check: "M20 6 9 17l-5-5",
};

export function Icon({ name, size = 20 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
