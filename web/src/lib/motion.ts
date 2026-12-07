// GSAP registration in one place. Only the landing page imports this module, so the app bundle
// does not carry GSAP. Plugins: ScrollTrigger (pinning, scrubbing), SplitText (headline lines),
// and useGSAP (scoped cleanup). All are free under GSAP's standard no-charge licence.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

export { gsap, ScrollTrigger, SplitText, useGSAP };
