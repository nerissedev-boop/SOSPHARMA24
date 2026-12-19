// Écrit la page web publique de confidentialité (adresse donnée à Google Play) à partir des textes de l'app,
// pour que l'écran et la page disent la même chose. Lancer après tout changement de « confidentialite » dans fr.json :
//   npm run confidentialite:page
// Le test src/modules/profil/__tests__/Confidentialite.test.tsx échoue si la page n'est plus à jour.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
export const CHEMIN_PAGE = resolve(ici, '../../sospharma-admin/public/confidentialite.html');
const CONTACT = 'aubembali@gmail.com';

const echapper = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function pageConfidentialite() {
  const { confidentialite: c } = JSON.parse(readFileSync(resolve(ici, '../src/commun/lib/i18n/fr.json'), 'utf8'));
  const sections = Object.entries(c.sections)
    .map(([cle, s]) => {
      const paragraphes = s.texte
        .split('\n\n')
        .map((p) => `    <p>${echapper(p)}</p>`)
        .join('\n');
      const contact =
        cle === 'responsable' ? `\n    <p><a href="mailto:${CONTACT}">${echapper(c.ecrire.replace('{{adresse}}', CONTACT))}</a></p>` : '';
      return `  <section>\n    <h2>${echapper(s.titre)}</h2>\n${paragraphes}${contact}\n  </section>`;
    })
    .join('\n');

  return `<!doctype html>
<!-- Fichier généré par sospharma-mobile/scripts/page-confidentialite.mjs : ne pas le modifier à la main. -->
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${echapper(c.titre)} · SOS Pharma 24</title>
  <style>
    body { margin: 0; background: #f3f5f3; color: #1c1f1a; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    main { max-width: 40rem; margin: 0 auto; padding: 2.5rem 1.25rem 4rem; }
    h1 { font-size: 1.75rem; line-height: 1.2; margin: 0 0 1rem; }
    .marque { color: #1b8a3e; font-weight: 700; font-size: .875rem; margin: 0 0 .5rem; }
    .intro { font-weight: 600; font-size: 1.0625rem; }
    h2 { font-size: 1.125rem; margin: 2rem 0 .5rem; }
    p { margin: 0 0 .75rem; color: #565d58; }
    .intro, h2 { color: #1c1f1a; }
    a { color: #1b8a3e; font-weight: 600; }
    a:focus-visible { outline: 2px solid #1b8a3e; outline-offset: 2px; }
    footer { margin-top: 2.5rem; padding-top: 1rem; border-top: 1px solid #dfe3df; font-size: .875rem; color: #5f6661; }
  </style>
</head>
<body>
<main>
  <p class="marque">SOS Pharma 24</p>
  <h1>${echapper(c.titre)}</h1>
  <p class="intro">${echapper(c.intro)}</p>
${sections}
  <footer>${echapper(c.misAJour)}</footer>
</main>
</body>
</html>
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(CHEMIN_PAGE, pageConfidentialite());
  console.log(`Page écrite : ${CHEMIN_PAGE}`);
}
