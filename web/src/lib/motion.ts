// GSAP registration in one place. Only the landing page imports this module, so the app bundle
// does not carry GSAP. Plugins used: ScrollTrigger (pinning, scrubbing) and useGSAP (scoped cleanup).
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export { gsap, ScrollTrigger, useGSAP };
