/** True in the website build (web/app), false in the extension. */
export const IS_WEB: boolean = import.meta.env?.VITE_PLATFORM === "web";
