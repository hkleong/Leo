const browser = {};
for (const k of Object.getOwnPropertyNames(globalThis)) browser[k] = "readonly";
for (const k of ["window", "document", "navigator", "location", "localStorage", "sessionStorage", "fetch", "Audio", "AudioContext", "webkitAudioContext", "requestAnimationFrame", "cancelAnimationFrame",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "getComputedStyle", "matchMedia", "MutationObserver", "ResizeObserver", "IntersectionObserver", "PerformanceObserver", "Image", "Blob", "File", "FileReader",
  "URL", "URLSearchParams", "HTMLElement", "Element", "Node", "NodeFilter", "Event", "CustomEvent", "KeyboardEvent", "history", "alert", "confirm", "prompt", "crypto", "performance", "screen", "innerWidth", "innerHeight",
  "devicePixelRatio", "addEventListener", "removeEventListener", "DOMParser", "XMLSerializer", "Path2D", "OffscreenCanvas", "createImageBitmap", "visualViewport", "scrollTo", "open", "print", "TextEncoder", "TextDecoder",
  "WebSocket", "RTCPeerConnection", "Peer", "Notification", "caches", "indexedDB", "speechSynthesis", "SpeechSynthesisUtterance", "BroadcastChannel", "AbortController", "FormData", "Headers", "Response", "Request",
  "atob", "btoa", "structuredClone", "queueMicrotask", "requestIdleCallback", "HTMLCanvasElement", "HTMLImageElement", "HTMLVideoElement", "HTMLMediaElement", "MediaSource", "DOMRect", "WakeLock", "ClipboardItem",
  "OfflineAudioContext", "AudioBuffer", "GainNode", "VideoFrame", "ImageData", "Option", "CSS", "navigation", "document", "self", "top", "parent", "frames", "name", "status", "event", "external", "chrome", "SVGElement",
  "PointerEvent", "TouchEvent", "MouseEvent", "WheelEvent", "FocusEvent", "InputEvent", "AnimationEvent", "TransitionEvent", "DragEvent", "ErrorEvent", "PromiseRejectionEvent", "PageTransitionEvent", "HashChangeEvent", "StorageEvent"]) browser[k] = "readonly";
module.exports = [{
  files: ["**/*.js"],
  languageOptions: { ecmaVersion: 2023, sourceType: "script", globals: browser },
  rules: { "no-undef": "error", "no-unused-vars": ["warn", { vars: "all", args: "none", caughtErrors: "none" }] },
}];
