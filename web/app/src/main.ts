import "./chromeStandIn";

// The background code first: the panel talks to it as soon as it starts.
await import("../../../src/background/index");
await import("../../../src/sidepanel/main");
await import("./web.css");
