// GSAP registration in one place. Only the landing page imports this module, so the app bundle
// does not carry GSAP. Plugins: ScrollTrigger (pinning, scrubbing) and SplitText (headline lines).
// Both are free under GSAP's standard no-charge licence.
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";

gsap.registerPlugin(ScrollTrigger, SplitText);

export { gsap, ScrollTrigger, SplitText };
