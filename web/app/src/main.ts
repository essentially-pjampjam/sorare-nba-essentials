import "./chromeStandIn";
import { loadWebSession } from "../../../src/shared/webSession";

// The first question to Sorare already has to know whether somebody is signed in.
await loadWebSession();

// The background code first: the panel talks to it as soon as it starts.
await import("../../../src/background/index");
await import("../../../src/sidepanel/main");
await import("./web.css");
