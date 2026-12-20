/* 主栏图标：24 格线稿，颜色跟随文字 */
const PATHS = {
  tanks:'<rect x="3.5" y="6" width="17" height="12.5" rx="2"/><path d="M3.5 10.2c2.1-1.3 3.6 1 5.7 0s3.5-1 5.6 0 3.6 1 5.7 0"/>',
  day:'<circle cx="12" cy="12" r="3.8"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>',
  dusk:'<path d="M3 17.5h18M6.5 20.8h11M7.4 14.2a4.7 4.7 0 0 1 9.2 0M12 4.5v2.3M4.6 8.4l1.7 1.5M19.4 8.4l-1.7 1.5"/>',
  night:'<path d="M19.8 14.4A8 8 0 1 1 9.6 4.2a6.4 6.4 0 0 0 10.2 10.2z"/>',
  light:'<path d="M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20"/><circle cx="15" cy="7.5" r="2.4"/><circle cx="9" cy="16.5" r="2.4"/>',
  plant:'<path d="M12 21V9M12 13.5c-1-3-3.4-4.6-6.8-4.6.3 3.2 2.8 5 6.8 4.6zM12 10.5c.2-3.6 2-6 5.6-7.2.8 3.9-1.4 6.6-5.6 7.2zM12 18.5c1-2.6 3.2-3.9 6.4-3.7-.6 2.8-2.8 4.2-6.4 3.7z"/>',
  coral:'<path d="M12 21v-7.5M12 13.5V4.5M12 16.5c-3.6 0-5.6-2-5.6-5.2V8M6.4 12.2H3.8V10M12 14c3.6 0 5.8-1.8 5.8-5V5.5M17.8 10.5h2.6V8.5M8.5 21h7"/>',
  deep:'<path d="M3.5 7c2.1-1.6 3.6 1.2 5.7 0s3.5-1.2 5.6 0 3.6 1.2 5.7 0M3.5 12c2.1-1.6 3.6 1.2 5.7 0s3.5-1.2 5.6 0 3.6 1.2 5.7 0M3.5 17c2.1-1.6 3.6 1.2 5.7 0s3.5-1.2 5.6 0 3.6 1.2 5.7 0"/>',
  feed:'<path d="M6.5 3.8h11l-1.5 4H8z"/><g fill="currentColor" stroke="none"><circle cx="9" cy="12.2" r="1.3"/><circle cx="14.6" cy="11.8" r="1.1"/><circle cx="12" cy="16" r="1.4"/><circle cx="16" cy="18.6" r="1"/><circle cx="8" cy="19.4" r="1"/></g>',
  edit:'<path d="M12 20.5v-8M12 12.5c0-4.3-2.5-7.2-6.8-7.9.2 4.4 2.7 7.3 6.8 7.9zM12 15c.4-3.4 2.7-5.7 6.6-6-.4 3.5-2.7 5.7-6.6 6zM7.5 20.5h9"/>',
  left:'<path d="M5 9.5h9a5 5 0 0 1 0 10h-3.5M8.6 5.6 4.7 9.5l3.9 3.9"/>', right:'<path d="M19 9.5h-9a5 5 0 0 0 0 10h3.5M15.4 5.6l3.9 3.9-3.9 3.9"/>',
  more:'<path d="M12 5.5v13M5.5 12h13"/>', less:'<path d="M5.5 12h13"/>', reset:'<path d="M5 12a7 7 0 1 0 2.4-5.3M5 4.2v4h4"/>',
  undo:'<path d="M9 7.2 4.7 11.5 9 15.8M4.7 11.5h14.6v5.3"/>', drop:'<path d="m7 7 10 10M17 7 7 17"/>', save:'<path d="m5.5 12.8 4.2 4.2 8.8-9.5"/>',
};
/** @param {keyof typeof PATHS} name */
export function icon(name){
  const s = document.createElementNS('http://www.w3.org/2000/svg','svg'); s.setAttribute('viewBox','0 0 24 24'); s.setAttribute('aria-hidden','true'); s.classList.add('icon'); s.innerHTML = PATHS[name]; return s;      // 只有上面的固定字符串，没有外来内容
}
