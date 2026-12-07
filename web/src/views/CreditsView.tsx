import styles from "./Views.module.css";

const CREDITS: { name: string; use: string; licence: string }[] = [
  { name: "GRID match data", use: "Event feeds, series index and ability supplement. Used only through binned aggregates.", licence: "Hackathon data licence. Not redistributed in this repository." },
  { name: "Big Shoulders Display", use: "Display face (Latin subset, self-hosted).", licence: "SIL Open Font Licence 1.1 (Fontsource package)." },
  { name: "Schibsted Grotesk", use: "Text face (Latin subset, self-hosted).", licence: "SIL Open Font Licence 1.1 (Fontsource package)." },
  { name: "JetBrains Mono", use: "Data and label face (Latin subset, self-hosted).", licence: "SIL Open Font Licence 1.1 (Fontsource package)." },
  { name: "Archivo", use: "Comparison face on the style tile only.", licence: "SIL Open Font Licence 1.1 (Fontsource package)." },
  { name: "React, Vite, TypeScript", use: "Application and build.", licence: "MIT (React, Vite), Apache-2.0 (TypeScript)." },
  { name: "GSAP and @gsap/react", use: "Landing page choreography.", licence: "GSAP standard no-charge licence (gsap.com/standard-license)." },
  { name: "Lenis", use: "Smooth scrolling on the landing page and method page only.", licence: "MIT." },
];

export default function CreditsView() {
  return (
    <article className={styles.page}>
      <header className={styles.pageHead}>
        <h1 className={`display ${styles.h1}`}>Sources and licences</h1>
      </header>
      <table className={styles.table}>
        <caption className="mono">Each dependency and data source, with its use and licence.</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Use</th>
            <th scope="col">Licence</th>
          </tr>
        </thead>
        <tbody>
          {CREDITS.map((c) => (
            <tr key={c.name}>
              <th scope="row">{c.name}</th>
              <td>{c.use}</td>
              <td>{c.licence}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mono">
        Built for the Cloud9 x JetBrains Sky&apos;s The Limit Hackathon 2026. VALORANT and League of Legends are
        trademarks of Riot Games, Inc. This project is not endorsed by Riot Games. No Riot logos, fonts, map art or
        icons are used.
      </p>
    </article>
  );
}
